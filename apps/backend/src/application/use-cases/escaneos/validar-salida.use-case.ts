import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  BITACORA_REPOSITORY,
  BitacoraRepositoryPort,
  BOLETO_REPOSITORY,
  BoletoRepositoryPort,
  ESCANEO_REPOSITORY,
  EscaneoRepositoryPort,
  EVENTO_ESCANEADOR_REPOSITORY,
  EVENTO_REPOSITORY,
  EventoEscaneadorRepositoryPort,
  EventoRepositoryPort,
  VENTA_REPOSITORY,
  VentaRepositoryPort,
} from '@application/ports/repositories.port';
import { TRANSACCION, TransaccionPort } from '@application/ports/transaccion.port';
import { ResultadoValidacionDto, ValidarSalidaDto } from '@application/dtos/escaneos.dto';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { EventoEntity } from '@domain/entities/evento.entity';
import { ESTADOS_TERMINALES } from '@domain/enums/estado-boleto.enum';
import { ResultadoEscaneo } from '@domain/enums/resultado-escaneo.enum';
import { TipoEscaneo } from '@domain/enums/tipo-escaneo.enum';
import { TokenValidacion } from '@domain/value-objects/token-validacion.vo';
import { ContextoEscaneo } from './validar-entrada.use-case';
import { verificarEventoEscaneo } from './verificar-evento-escaneo';

const MAX_REINTENTOS_CONCURRENCIA = 3;

/**
 * Registra la salida de una o mas personas de un boleto que ya habian ingresado,
 * liberando cupo para que puedan volver a validarse por la entrada mas adelante.
 * No interfiere con el flujo de validar-entrada: solo decrementa personasIngresadas.
 * Igual que la entrada, exige evento activo, escaneador asignado y boleto de ese evento.
 * Respeta el control de reingreso del evento (V-16): si no lo permite, no registra salidas;
 * si tiene limite, no registra mas de maxReingresos salidas por boleto.
 */
@Injectable()
export class ValidarSalidaUseCase {
  private readonly logger = new Logger(ValidarSalidaUseCase.name);

  constructor(
    @Inject(BOLETO_REPOSITORY) private readonly boletoRepository: BoletoRepositoryPort,
    @Inject(VENTA_REPOSITORY) private readonly ventaRepository: VentaRepositoryPort,
    @Inject(ESCANEO_REPOSITORY) private readonly escaneoRepository: EscaneoRepositoryPort,
    @Inject(BITACORA_REPOSITORY) private readonly bitacoraRepository: BitacoraRepositoryPort,
    @Inject(EVENTO_REPOSITORY) private readonly eventoRepository: EventoRepositoryPort,
    @Inject(EVENTO_ESCANEADOR_REPOSITORY)
    private readonly eventoEscaneadorRepository: EventoEscaneadorRepositoryPort,
    @Inject(TRANSACCION) private readonly transaccion: TransaccionPort,
  ) {}

  async execute(dto: ValidarSalidaDto, contexto: ContextoEscaneo): Promise<ResultadoValidacionDto> {
    const evento = await verificarEventoEscaneo(
      dto.eventoId,
      contexto,
      this.eventoRepository,
      this.eventoEscaneadorRepository,
    );

    if (!evento || !evento.estaActivo()) {
      await this.bitacoraRepository.registrar({
        usuarioId: contexto.escaneadorId,
        accion: `ESCANEO_SALIDA_${ResultadoEscaneo.EVENTO_CERRADO.toUpperCase()}`,
        entidadAfectada: 'Boleto',
        entidadId: dto.uuid,
        detalles: evento ? `Evento ${evento.id} cerrado` : `Evento ${dto.eventoId} no existe`,
        ipAddress: contexto.ipAddress,
      });
      return {
        resultado: ResultadoEscaneo.EVENTO_CERRADO,
        mensaje: evento ? 'EVENTO CERRADO, NO ADMITE SALIDAS' : 'EVENTO NO ENCONTRADO',
        evento: evento ? { id: evento.id, nombre: evento.nombre } : undefined,
      };
    }

    const resultado = await this.validarBoleto(dto, contexto, evento);
    return { ...resultado, evento: { id: evento.id, nombre: evento.nombre } };
  }

  private async validarBoleto(
    dto: ValidarSalidaDto,
    contexto: ContextoEscaneo,
    evento: EventoEntity,
  ): Promise<ResultadoValidacionDto> {
    const boleto = await this.boletoRepository.findById(dto.uuid);

    if (!boleto) {
      await this.bitacoraRepository.registrar({
        usuarioId: contexto.escaneadorId,
        accion: 'ESCANEO_QR_NO_VALIDO',
        entidadAfectada: 'Boleto',
        entidadId: dto.uuid,
        detalles: 'UUID no corresponde a ningun boleto',
        ipAddress: contexto.ipAddress,
      });
      return { resultado: ResultadoEscaneo.INVALIDO, mensaje: 'QR NO VALIDO' };
    }

    const tokenHash = TokenValidacion.hashear(dto.token);
    if (tokenHash !== boleto.tokenValidacionHash) {
      await this.registrarEscaneo(boleto.id, contexto, 0, ResultadoEscaneo.INVALIDO);
      return { resultado: ResultadoEscaneo.INVALIDO, mensaje: 'QR NO VALIDO' };
    }

    if (boleto.eventoId !== evento.id) {
      await this.registrarEscaneo(boleto.id, contexto, 0, ResultadoEscaneo.OTRO_EVENTO);
      return { resultado: ResultadoEscaneo.OTRO_EVENTO, mensaje: 'BOLETO DE OTRO EVENTO' };
    }

    if (ESTADOS_TERMINALES.has(boleto.estado)) {
      return this.responderFraude(boleto, contexto);
    }

    if (!evento.permiteReingreso) {
      await this.registrarEscaneo(boleto.id, contexto, 0, ResultadoEscaneo.REINGRESO_NO_PERMITIDO);
      return {
        resultado: ResultadoEscaneo.REINGRESO_NO_PERMITIDO,
        mensaje: 'ESTE EVENTO NO PERMITE REINGRESO, NO SE REGISTRAN SALIDAS',
      };
    }

    if (boleto.personasIngresadas <= 0) {
      await this.registrarEscaneo(boleto.id, contexto, 0, ResultadoEscaneo.SIN_INGRESOS);
      return {
        resultado: ResultadoEscaneo.SIN_INGRESOS,
        mensaje: 'NO HAY PERSONAS DE ESTE BOLETO DENTRO DEL EVENTO',
      };
    }

    if (boleto.alcanzoLimiteDeSalidas(evento.maxReingresos)) {
      return this.responderLimiteReingresos(boleto, contexto);
    }

    const cantidadSalen = Math.min(dto.personasSalen ?? boleto.personasIngresadas, boleto.personasIngresadas);
    // CAS e INSERT del escaneo en una sola transaccion (P-03): si el insert falla se revierte la
    // salida y la puerta recibe un error, en vez de liberar cupo sin registro.
    const boletoActualizado = await this.transaccion.ejecutar(async () => {
      const actualizado = await this.registrarSalidaConReintentos(
        boleto,
        cantidadSalen,
        evento.maxReingresos,
      );
      if (actualizado) {
        await this.crearEscaneo(actualizado.id, contexto, cantidadSalen, ResultadoEscaneo.SALIDA_VALIDA);
      }
      return actualizado;
    });
    if (!boletoActualizado) {
      const recargado = await this.recargar(boleto.id);
      // Perdio la carrera: si fue contra una cancelacion/reembolso/bloqueo es fraude, no "sin ingresos".
      if (ESTADOS_TERMINALES.has(recargado.estado)) {
        return this.responderFraude(recargado, contexto);
      }
      // O contra otra salida simultanea que gasto la ultima permitida.
      if (recargado.alcanzoLimiteDeSalidas(evento.maxReingresos)) {
        return this.responderLimiteReingresos(recargado, contexto);
      }
      await this.registrarEscaneo(recargado.id, contexto, 0, ResultadoEscaneo.SIN_INGRESOS);
      return {
        resultado: ResultadoEscaneo.SIN_INGRESOS,
        mensaje: 'NO HAY PERSONAS DE ESTE BOLETO DENTRO DEL EVENTO',
      };
    }

    await this.auditarEscaneo(boletoActualizado.id, contexto, ResultadoEscaneo.SALIDA_VALIDA);

    const venta = await this.ventaRepository.findById(boletoActualizado.ventaId);
    return {
      resultado: ResultadoEscaneo.SALIDA_VALIDA,
      mensaje: 'SALIDA REGISTRADA',
      boleto: {
        folio: boletoActualizado.folio,
        nombreComprador: venta?.nombreComprador ?? '',
        personasCompradas: boletoActualizado.personasCompradas,
        personasIngresadas: boletoActualizado.personasIngresadas,
        fechaCompra: venta?.fechaCompra ?? boletoActualizado.createdAt,
      },
    };
  }

  private async registrarSalidaConReintentos(
    boletoInicial: BoletoEntity,
    cantidadSalen: number,
    maxSalidas: number | null,
  ): Promise<BoletoEntity | null> {
    let boletoActual = boletoInicial;

    for (let intento = 0; intento < MAX_REINTENTOS_CONCURRENCIA; intento++) {
      if (
        boletoActual.personasIngresadas <= 0 ||
        ESTADOS_TERMINALES.has(boletoActual.estado) ||
        boletoActual.alcanzoLimiteDeSalidas(maxSalidas)
      ) {
        return null;
      }

      const personasIngresadasEsperadas = boletoActual.personasIngresadas;
      const copia = this.clonar(boletoActual);
      copia.registrarSalida(cantidadSalen);

      const aplicado = await this.boletoRepository.actualizarIngresoAtomico(
        boletoActual.id,
        personasIngresadasEsperadas,
        copia.personasIngresadas,
        copia.estado,
        { maxSalidas },
      );

      if (aplicado) {
        return copia;
      }

      boletoActual = await this.recargar(boletoActual.id);
    }

    throw new ConflictException('No se pudo registrar la salida por alta concurrencia, intente nuevamente');
  }

  private async responderFraude(
    boleto: BoletoEntity,
    contexto: ContextoEscaneo,
  ): Promise<ResultadoValidacionDto> {
    await this.registrarEscaneo(boleto.id, contexto, 0, ResultadoEscaneo.FRAUDE);
    return {
      resultado: ResultadoEscaneo.FRAUDE,
      mensaje: `Boleto en estado ${boleto.estado}, no admite salida`,
    };
  }

  private async responderLimiteReingresos(
    boleto: BoletoEntity,
    contexto: ContextoEscaneo,
  ): Promise<ResultadoValidacionDto> {
    await this.registrarEscaneo(boleto.id, contexto, 0, ResultadoEscaneo.LIMITE_REINGRESOS);
    return {
      resultado: ResultadoEscaneo.LIMITE_REINGRESOS,
      mensaje: 'EL BOLETO YA ALCANZO EL LIMITE DE REINGRESOS DEL EVENTO',
    };
  }

  private async registrarEscaneo(
    boletoId: string,
    contexto: ContextoEscaneo,
    cantidad: number,
    resultado: ResultadoEscaneo,
  ): Promise<void> {
    await this.crearEscaneo(boletoId, contexto, cantidad, resultado);
    await this.auditarEscaneo(boletoId, contexto, resultado);
  }

  private async crearEscaneo(
    boletoId: string,
    contexto: ContextoEscaneo,
    cantidad: number,
    resultado: ResultadoEscaneo,
  ): Promise<void> {
    await this.escaneoRepository.create({
      boletoId,
      escaneadorId: contexto.escaneadorId,
      personasIngresadasEnEsteEscaneo: cantidad,
      resultado,
      tipo: TipoEscaneo.SALIDA,
      ipAddress: contexto.ipAddress,
      deviceInfo: contexto.deviceInfo,
    });
  }

  // Best-effort: el escaneo ya quedo guardado (es el registro que cuenta); si la bitacora falla
  // se deja en el log en vez de responder 500 por una salida que si se conto.
  private async auditarEscaneo(
    boletoId: string,
    contexto: ContextoEscaneo,
    resultado: ResultadoEscaneo,
  ): Promise<void> {
    try {
      await this.bitacoraRepository.registrar({
        usuarioId: contexto.escaneadorId,
        accion: `ESCANEO_SALIDA_${resultado.toUpperCase()}`,
        entidadAfectada: 'Boleto',
        entidadId: boletoId,
        detalles: null,
        ipAddress: contexto.ipAddress,
      });
    } catch (error) {
      this.logger.error(
        `No se pudo registrar en bitacora la salida ${resultado} del boleto ${boletoId}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  private async recargar(boletoId: string): Promise<BoletoEntity> {
    const boleto = await this.boletoRepository.findById(boletoId);
    if (!boleto) {
      throw new NotFoundException('Boleto no encontrado');
    }
    return boleto;
  }

  private clonar(boleto: BoletoEntity): BoletoEntity {
    return new BoletoEntity(
      boleto.id,
      boleto.folio,
      boleto.ventaId,
      boleto.eventoId,
      boleto.tokenValidacionHash,
      boleto.personasCompradas,
      boleto.personasIngresadas,
      boleto.estado,
      boleto.pdfUrl,
      boleto.createdAt,
      boleto.updatedAt,
      boleto.salidasRegistradas,
    );
  }
}

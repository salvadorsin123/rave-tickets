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
  USUARIO_REPOSITORY,
  UsuarioRepositoryPort,
  VENTA_REPOSITORY,
  VentaRepositoryPort,
} from '@application/ports/repositories.port';
import { TRANSACCION, TransaccionPort } from '@application/ports/transaccion.port';
import { ResultadoValidacionDto, ValidarEntradaDto } from '@application/dtos/escaneos.dto';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { ESTADOS_TERMINALES } from '@domain/enums/estado-boleto.enum';
import { ResultadoEscaneo } from '@domain/enums/resultado-escaneo.enum';
import { TipoEscaneo } from '@domain/enums/tipo-escaneo.enum';
import { TokenValidacion } from '@domain/value-objects/token-validacion.vo';
import { verificarEventoEscaneo } from './verificar-evento-escaneo';

const MAX_REINTENTOS_CONCURRENCIA = 3;

export interface ContextoEscaneo {
  escaneadorId: string;
  /** Rol de quien escanea: decide si necesita estar asignado al evento. */
  rol: string;
  ipAddress: string | null;
  deviceInfo: string | null;
}

/**
 * UC-25/26/27/30/31/32: valida un QR, registra el ingreso (parcial o total)
 * de forma atomica (compare-and-swap sobre personasIngresadas para soportar
 * escaneos concurrentes sobre el mismo boleto) y deja rastro en bitacora.
 * El escaneo se hace en la puerta de un evento: el evento debe estar activo, el
 * escaneador asignado a el y el boleto debe pertenecerle.
 */
@Injectable()
export class ValidarEntradaUseCase {
  private readonly logger = new Logger(ValidarEntradaUseCase.name);

  constructor(
    @Inject(BOLETO_REPOSITORY) private readonly boletoRepository: BoletoRepositoryPort,
    @Inject(VENTA_REPOSITORY) private readonly ventaRepository: VentaRepositoryPort,
    @Inject(ESCANEO_REPOSITORY) private readonly escaneoRepository: EscaneoRepositoryPort,
    @Inject(BITACORA_REPOSITORY) private readonly bitacoraRepository: BitacoraRepositoryPort,
    @Inject(USUARIO_REPOSITORY) private readonly usuarioRepository: UsuarioRepositoryPort,
    @Inject(EVENTO_REPOSITORY) private readonly eventoRepository: EventoRepositoryPort,
    @Inject(EVENTO_ESCANEADOR_REPOSITORY)
    private readonly eventoEscaneadorRepository: EventoEscaneadorRepositoryPort,
    @Inject(TRANSACCION) private readonly transaccion: TransaccionPort,
  ) {}

  async execute(dto: ValidarEntradaDto, contexto: ContextoEscaneo): Promise<ResultadoValidacionDto> {
    const evento = await verificarEventoEscaneo(
      dto.eventoId,
      contexto,
      this.eventoRepository,
      this.eventoEscaneadorRepository,
    );

    if (!evento || !evento.estaActivo()) {
      await this.bitacoraRepository.registrar({
        usuarioId: contexto.escaneadorId,
        accion: `ESCANEO_${ResultadoEscaneo.EVENTO_CERRADO.toUpperCase()}`,
        entidadAfectada: 'Boleto',
        entidadId: dto.uuid,
        detalles: evento ? `Evento ${evento.id} cerrado` : `Evento ${dto.eventoId} no existe`,
        ipAddress: contexto.ipAddress,
      });
      return {
        resultado: ResultadoEscaneo.EVENTO_CERRADO,
        mensaje: evento ? 'EVENTO CERRADO, NO ADMITE INGRESOS' : 'EVENTO NO ENCONTRADO',
        evento: evento ? { id: evento.id, nombre: evento.nombre } : undefined,
      };
    }

    const resultado = await this.validarBoleto(dto, contexto, evento.id);
    return { ...resultado, evento: { id: evento.id, nombre: evento.nombre } };
  }

  private async validarBoleto(
    dto: ValidarEntradaDto,
    contexto: ContextoEscaneo,
    eventoId: string,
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

    if (boleto.eventoId !== eventoId) {
      await this.registrarEscaneo(boleto.id, contexto, 0, ResultadoEscaneo.OTRO_EVENTO);
      return { resultado: ResultadoEscaneo.OTRO_EVENTO, mensaje: 'BOLETO DE OTRO EVENTO' };
    }

    if (ESTADOS_TERMINALES.has(boleto.estado)) {
      return this.responderFraude(boleto, contexto);
    }

    if (boleto.cupoDisponible <= 0) {
      return this.responderYaUtilizada(boleto, contexto);
    }

    const cantidadIngresan = Math.min(dto.personasIngresan ?? boleto.cupoDisponible, boleto.cupoDisponible);
    // CAS e INSERT del escaneo en una sola transaccion (P-03): si el insert falla se revierte el
    // ingreso y la puerta recibe un error, en vez de dejar a la persona dentro sin registro.
    const boletoActualizado = await this.transaccion.ejecutar(async () => {
      const actualizado = await this.registrarIngresoConReintentos(boleto, cantidadIngresan);
      if (actualizado) {
        await this.crearEscaneo(actualizado.id, contexto, cantidadIngresan, ResultadoEscaneo.VALIDO);
      }
      return actualizado;
    });
    if (!boletoActualizado) {
      // Perdio la carrera: si fue contra una cancelacion/reembolso/bloqueo es fraude, no "ya utilizada".
      const recargado = await this.recargar(boleto.id);
      return ESTADOS_TERMINALES.has(recargado.estado)
        ? this.responderFraude(recargado, contexto)
        : this.responderYaUtilizada(recargado, contexto);
    }

    await this.auditarEscaneo(boletoActualizado.id, contexto, ResultadoEscaneo.VALIDO);

    const venta = await this.ventaRepository.findById(boletoActualizado.ventaId);
    return {
      resultado: ResultadoEscaneo.VALIDO,
      mensaje: 'ENTRADA VALIDA',
      boleto: {
        folio: boletoActualizado.folio,
        nombreComprador: venta?.nombreComprador ?? '',
        personasCompradas: boletoActualizado.personasCompradas,
        personasIngresadas: boletoActualizado.personasIngresadas,
        fechaCompra: venta?.fechaCompra ?? boletoActualizado.createdAt,
      },
    };
  }

  private async registrarIngresoConReintentos(
    boletoInicial: BoletoEntity,
    cantidadIngresan: number,
  ): Promise<BoletoEntity | null> {
    let boletoActual = boletoInicial;

    for (let intento = 0; intento < MAX_REINTENTOS_CONCURRENCIA; intento++) {
      if (boletoActual.cupoDisponible <= 0 || ESTADOS_TERMINALES.has(boletoActual.estado)) {
        return null;
      }

      const personasIngresadasEsperadas = boletoActual.personasIngresadas;
      const copia = this.clonar(boletoActual);
      copia.registrarIngreso(cantidadIngresan);

      const aplicado = await this.boletoRepository.actualizarIngresoAtomico(
        boletoActual.id,
        personasIngresadasEsperadas,
        copia.personasIngresadas,
        copia.estado,
      );

      if (aplicado) {
        return copia;
      }

      boletoActual = await this.recargar(boletoActual.id);
    }

    throw new ConflictException('No se pudo registrar el ingreso por alta concurrencia, intente nuevamente');
  }

  private async responderFraude(
    boleto: BoletoEntity,
    contexto: ContextoEscaneo,
  ): Promise<ResultadoValidacionDto> {
    await this.registrarEscaneo(boleto.id, contexto, 0, ResultadoEscaneo.FRAUDE);
    return {
      resultado: ResultadoEscaneo.FRAUDE,
      mensaje: `Boleto en estado ${boleto.estado}, no admite ingreso`,
    };
  }

  private async responderYaUtilizada(
    boleto: BoletoEntity,
    contexto: ContextoEscaneo,
  ): Promise<ResultadoValidacionDto> {
    const primerIngreso = await this.escaneoRepository.primerIngresoDe(boleto.id);
    await this.registrarEscaneo(boleto.id, contexto, 0, ResultadoEscaneo.YA_UTILIZADO);
    const escaneadorAnterior = primerIngreso
      ? await this.usuarioRepository.findById(primerIngreso.escaneadorId)
      : null;

    return {
      resultado: ResultadoEscaneo.YA_UTILIZADO,
      mensaje: 'ESTA ENTRADA YA FUE UTILIZADA',
      primerIngreso: primerIngreso
        ? {
            fechaHora: primerIngreso.fechaHora,
            escaneadorNombre: escaneadorAnterior?.nombre ?? 'Desconocido',
          }
        : undefined,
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
      tipo: TipoEscaneo.ENTRADA,
      ipAddress: contexto.ipAddress,
      deviceInfo: contexto.deviceInfo,
    });
  }

  // Best-effort: el escaneo ya quedo guardado (es el registro que cuenta); si la bitacora falla
  // se deja en el log en vez de responder 500 por un ingreso que si se conto.
  private async auditarEscaneo(
    boletoId: string,
    contexto: ContextoEscaneo,
    resultado: ResultadoEscaneo,
  ): Promise<void> {
    try {
      await this.bitacoraRepository.registrar({
        usuarioId: contexto.escaneadorId,
        accion: `ESCANEO_${resultado.toUpperCase()}`,
        entidadAfectada: 'Boleto',
        entidadId: boletoId,
        detalles: null,
        ipAddress: contexto.ipAddress,
      });
    } catch (error) {
      this.logger.error(
        `No se pudo registrar en bitacora el escaneo ${resultado} del boleto ${boletoId}`,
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

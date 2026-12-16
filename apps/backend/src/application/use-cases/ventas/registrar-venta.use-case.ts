import { ForbiddenException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  BITACORA_REPOSITORY,
  BitacoraRepositoryPort,
  EVENTO_REPOSITORY,
  EventoRepositoryPort,
  VENTA_REPOSITORY,
  VentaRepositoryPort,
} from '@application/ports/repositories.port';
import { RegistrarVentaDto } from '@application/dtos/ventas.dto';
import { GenerarBoletoUseCase } from '@application/use-cases/boletos/generar-boleto.use-case';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { VentaEntity } from '@domain/entities/venta.entity';
import { RolNombre } from '@domain/enums/rol.enum';
import { Dinero } from '@domain/value-objects/dinero.vo';
import { TokenValidacion } from '@domain/value-objects/token-validacion.vo';
import { asegurarPropietario } from '@application/use-cases/eventos/politica-propiedad';

export interface VentaConBoleto {
  venta: VentaEntity;
  boleto: BoletoEntity;
  /** true si la venta y el boleto quedaron guardados pero el PDF no: hay que regenerarlo. */
  pdfPendiente: boolean;
}

// La regla de quien regala boletos no debe depender de como este protegido el endpoint que
// llame a este caso de uso. El creador solo llega a emitirlas en sus eventos (propiedad, abajo).
const ROLES_CORTESIA: string[] = [RolNombre.ADMIN, RolNombre.SUPER_ADMIN, RolNombre.CREADOR];

/** UC-06: registra la venta y dispara automaticamente UC-29 (generar boleto). */
@Injectable()
export class RegistrarVentaUseCase {
  private readonly logger = new Logger(RegistrarVentaUseCase.name);

  constructor(
    @Inject(EVENTO_REPOSITORY) private readonly eventoRepository: EventoRepositoryPort,
    @Inject(VENTA_REPOSITORY) private readonly ventaRepository: VentaRepositoryPort,
    @Inject(BITACORA_REPOSITORY) private readonly bitacoraRepository: BitacoraRepositoryPort,
    private readonly generarBoletoUseCase: GenerarBoletoUseCase,
  ) {}

  async execute(
    dto: RegistrarVentaDto,
    registradoPorId: string,
    rol: string,
    ipAddress: string | null,
  ): Promise<VentaConBoleto> {
    const esCortesia = dto.esCortesia === true;
    if (esCortesia && !ROLES_CORTESIA.includes(rol)) {
      throw new ForbiddenException('Solo un administrador o el creador del evento puede emitir cortesias');
    }

    const evento = await this.eventoRepository.findById(dto.eventoId);
    if (!evento) {
      throw new NotFoundException('Evento no encontrado');
    }
    asegurarPropietario(evento, { sub: registradoPorId, rol });
    evento.asegurarPermiteVentas();

    // El importe nunca viene del cliente: sale del precio vigente del evento (o es 0 en una
    // cortesia) y se guarda como snapshot junto con el precio unitario aplicado.
    const montoTotal = esCortesia ? Dinero.cero() : evento.calcularMontoVenta(dto.cantidadPersonas);

    // Venta y boleto (con su folio) se crean en una sola transaccion: si algo falla no queda
    // una venta cobrada sin boleto. El PDF se genera despues del commit.
    const token = TokenValidacion.generar();
    const { venta, boleto: boletoCreado } = await this.ventaRepository.registrarConBoleto(
      {
        eventoId: dto.eventoId,
        nombreComprador: dto.nombreComprador,
        email: dto.email ?? null,
        cantidadPersonas: dto.cantidadPersonas,
        montoTotal,
        precioUnitarioAplicado: evento.precioBase === null ? null : Dinero.desdeDecimal(evento.precioBase),
        esCortesia,
        motivoCortesia: esCortesia ? (dto.motivoCortesia ?? null) : null,
        registradoPorId,
      },
      token.hash,
    );

    // Todo boleto emitido sin cobro queda en bitacora con quien lo emitio y por que. La venta
    // ya esta confirmada (y guarda esCortesia, motivo y registradoPorId): si la bitacora falla
    // no se responde 500, que empujaria a reintentar y duplicar la venta.
    if (montoTotal.esCero()) {
      await this.bitacoraRepository
        .registrar({
          usuarioId: registradoPorId,
          accion: esCortesia ? 'VENTA_CORTESIA' : 'VENTA_MONTO_CERO',
          entidadAfectada: 'Venta',
          entidadId: venta.id,
          detalles: esCortesia
            ? `Folio ${boletoCreado.folio}. Motivo: ${venta.motivoCortesia}`
            : `Folio ${boletoCreado.folio}. El evento tiene precioBase = 0`,
          ipAddress,
        })
        .catch((error: unknown) =>
          this.logger.error(`No se pudo registrar en bitacora la venta sin cobro ${venta.id}`, error),
        );
    }

    try {
      const boleto = await this.generarBoletoUseCase.execute(venta, boletoCreado, token.valorPlano);
      return { venta, boleto, pdfPendiente: false };
    } catch (error) {
      // La venta ya esta confirmada y el boleto es valido: responder 500 empujaba a reintentar
      // y duplicar la venta. Se devuelve el boleto sin PDF para que se regenere desde
      // POST /boletos/:id/regenerar-pdf.
      const mensaje = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Venta ${venta.id} registrada pero fallo el PDF del boleto ${boletoCreado.folio}: ${mensaje}`,
        error instanceof Error ? error.stack : undefined,
      );
      await this.bitacoraRepository
        .registrar({
          usuarioId: registradoPorId,
          accion: 'BOLETO_PDF_FALLIDO',
          entidadAfectada: 'Boleto',
          entidadId: boletoCreado.id,
          detalles: `Folio ${boletoCreado.folio}. ${mensaje}`,
          ipAddress,
        })
        .catch(() => undefined);
      return { venta, boleto: boletoCreado, pdfPendiente: true };
    }
  }
}

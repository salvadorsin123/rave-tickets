import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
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
import { TokenValidacion } from '@domain/value-objects/token-validacion.vo';

export interface VentaConBoleto {
  venta: VentaEntity;
  boleto: BoletoEntity;
}

// Hoy todo /ventas ya exige admin, pero la regla de quien regala boletos no debe depender
// de como este protegido el endpoint que llame a este caso de uso.
const ROLES_CORTESIA: string[] = [RolNombre.ADMIN, RolNombre.SUPER_ADMIN];

/** UC-06: registra la venta y dispara automaticamente UC-29 (generar boleto). */
@Injectable()
export class RegistrarVentaUseCase {
  constructor(
    @Inject(EVENTO_REPOSITORY) private readonly eventoRepository: EventoRepositoryPort,
    @Inject(VENTA_REPOSITORY) private readonly ventaRepository: VentaRepositoryPort,
    @Inject(BITACORA_REPOSITORY) private readonly bitacoraRepository: BitacoraRepositoryPort,
    private readonly generarBoletoUseCase: GenerarBoletoUseCase,
  ) {}

  async execute(dto: RegistrarVentaDto, registradoPorId: string, rol: string): Promise<VentaConBoleto> {
    const esCortesia = dto.esCortesia === true;
    if (esCortesia && !ROLES_CORTESIA.includes(rol)) {
      throw new ForbiddenException('Solo un administrador puede emitir cortesias');
    }

    const evento = await this.eventoRepository.findById(dto.eventoId);
    if (!evento) {
      throw new NotFoundException('Evento no encontrado');
    }
    evento.asegurarPermiteVentas();

    // El importe nunca viene del cliente: sale del precio vigente del evento (o es 0 en una
    // cortesia) y se guarda como snapshot junto con el precio unitario aplicado.
    const montoTotal = esCortesia ? 0 : evento.calcularMontoVenta(dto.cantidadPersonas);

    // Venta y boleto (con su folio) se crean en una sola transaccion: si algo falla no queda
    // una venta cobrada sin boleto. El PDF se genera despues del commit; si falla, el boleto
    // ya existe y es valido.
    const token = TokenValidacion.generar();
    const { venta, boleto: boletoCreado } = await this.ventaRepository.registrarConBoleto(
      {
        eventoId: dto.eventoId,
        nombreComprador: dto.nombreComprador,
        email: dto.email ?? null,
        cantidadPersonas: dto.cantidadPersonas,
        montoTotal,
        precioUnitarioAplicado: evento.precioBase,
        esCortesia,
        motivoCortesia: esCortesia ? (dto.motivoCortesia ?? null) : null,
        registradoPorId,
      },
      token.hash,
    );

    // Todo boleto emitido sin cobro queda en bitacora con quien lo emitio y por que.
    if (montoTotal === 0) {
      await this.bitacoraRepository.registrar({
        usuarioId: registradoPorId,
        accion: esCortesia ? 'VENTA_CORTESIA' : 'VENTA_MONTO_CERO',
        entidadAfectada: 'Venta',
        entidadId: venta.id,
        detalles: esCortesia
          ? `Folio ${boletoCreado.folio}. Motivo: ${venta.motivoCortesia}`
          : `Folio ${boletoCreado.folio}. El evento tiene precioBase = 0`,
        ipAddress: null,
      });
    }

    const boleto = await this.generarBoletoUseCase.execute(venta, boletoCreado, token.valorPlano);

    return { venta, boleto };
  }
}

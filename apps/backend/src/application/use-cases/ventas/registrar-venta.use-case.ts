import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  EVENTO_REPOSITORY,
  EventoRepositoryPort,
  VENTA_REPOSITORY,
  VentaRepositoryPort,
} from '@application/ports/repositories.port';
import { RegistrarVentaDto } from '@application/dtos/ventas.dto';
import { GenerarBoletoUseCase } from '@application/use-cases/boletos/generar-boleto.use-case';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { VentaEntity } from '@domain/entities/venta.entity';
import { TokenValidacion } from '@domain/value-objects/token-validacion.vo';

export interface VentaConBoleto {
  venta: VentaEntity;
  boleto: BoletoEntity;
}

/** UC-06: registra la venta y dispara automaticamente UC-29 (generar boleto). */
@Injectable()
export class RegistrarVentaUseCase {
  constructor(
    @Inject(EVENTO_REPOSITORY) private readonly eventoRepository: EventoRepositoryPort,
    @Inject(VENTA_REPOSITORY) private readonly ventaRepository: VentaRepositoryPort,
    private readonly generarBoletoUseCase: GenerarBoletoUseCase,
  ) {}

  async execute(dto: RegistrarVentaDto, registradoPorId: string): Promise<VentaConBoleto> {
    const evento = await this.eventoRepository.findById(dto.eventoId);
    if (!evento) {
      throw new NotFoundException('Evento no encontrado');
    }
    evento.asegurarPermiteVentas();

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
        montoTotal: dto.montoTotal ?? null,
        registradoPorId,
      },
      token.hash,
    );

    const boleto = await this.generarBoletoUseCase.execute(venta, boletoCreado, token.valorPlano);

    return { venta, boleto };
  }
}

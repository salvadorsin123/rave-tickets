import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  EVENTO_REPOSITORY,
  EventoRepositoryPort,
  FiltroVentas,
  VENTA_REPOSITORY,
  VentaRepositoryPort,
} from '@application/ports/repositories.port';
import { VentaEntity } from '@domain/entities/venta.entity';
import {
  Actor,
  asegurarPropietarioDeEvento,
  creadorDelAlcance,
} from '@application/use-cases/eventos/politica-propiedad';

@Injectable()
export class ConsultarVentasUseCase {
  constructor(
    @Inject(VENTA_REPOSITORY) private readonly ventaRepository: VentaRepositoryPort,
    @Inject(EVENTO_REPOSITORY) private readonly eventoRepository: EventoRepositoryPort,
  ) {}

  /** Un creador solo ve las ventas de sus eventos; admin y super_admin, todas. */
  async execute(filtro: FiltroVentas, actor: Actor): Promise<VentaEntity[]> {
    return this.ventaRepository.findAll({ ...filtro, eventoCreadoPorId: creadorDelAlcance(actor) });
  }

  async obtenerPorId(ventaId: string, actor: Actor): Promise<VentaEntity> {
    const venta = await this.ventaRepository.findById(ventaId);
    if (!venta) {
      throw new NotFoundException('Venta no encontrada');
    }
    await asegurarPropietarioDeEvento(venta.eventoId, actor, this.eventoRepository);
    return venta;
  }
}

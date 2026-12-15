import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { EVENTO_REPOSITORY, EventoRepositoryPort, FiltroEventos } from '@application/ports/repositories.port';
import { EventoEntity } from '@domain/entities/evento.entity';
import { Actor, asegurarPropietario, alcanceEventos } from '@application/politicas/politica-acceso';

@Injectable()
export class ConsultarEventosUseCase {
  constructor(@Inject(EVENTO_REPOSITORY) private readonly eventoRepository: EventoRepositoryPort) {}

  /** Un creador solo ve sus eventos; admin y super_admin, todos. */
  async execute(filtro: FiltroEventos, actor: Actor): Promise<EventoEntity[]> {
    return this.eventoRepository.findAll({ ...filtro, creadoPorId: alcanceEventos(actor) });
  }

  async obtenerPorId(eventoId: string, actor: Actor): Promise<EventoEntity> {
    const evento = await this.eventoRepository.findById(eventoId);
    if (!evento) {
      throw new NotFoundException('Evento no encontrado');
    }
    asegurarPropietario(evento, actor);
    return evento;
  }
}

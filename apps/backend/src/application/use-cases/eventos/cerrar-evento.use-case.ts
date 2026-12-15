import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { EVENTO_REPOSITORY, EventoRepositoryPort } from '@application/ports/repositories.port';
import { EventoEntity } from '@domain/entities/evento.entity';
import { Actor, asegurarPropietario } from './politica-propiedad';

@Injectable()
export class CerrarEventoUseCase {
  constructor(@Inject(EVENTO_REPOSITORY) private readonly eventoRepository: EventoRepositoryPort) {}

  async execute(eventoId: string, actor: Actor): Promise<EventoEntity> {
    const evento = await this.eventoRepository.findById(eventoId);
    if (!evento) {
      throw new NotFoundException('Evento no encontrado');
    }
    asegurarPropietario(evento, actor);

    evento.cerrar();
    return this.eventoRepository.update(evento);
  }
}

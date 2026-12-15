import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { EVENTO_REPOSITORY, EventoRepositoryPort } from '@application/ports/repositories.port';
import { EventoEntity } from '@domain/entities/evento.entity';
import { Actor, asegurarPropietario } from '@application/politicas/politica-acceso';

@Injectable()
export class CerrarEventoUseCase {
  constructor(@Inject(EVENTO_REPOSITORY) private readonly eventoRepository: EventoRepositoryPort) {}

  async execute(eventoId: string, actor: Actor): Promise<EventoEntity> {
    const evento = await this.eventoRepository.findById(eventoId);
    if (!evento) {
      throw new NotFoundException('Evento no encontrado');
    }
    asegurarPropietario(evento, actor);

    const estadoAnterior = evento.estado;
    evento.cerrar();
    // CAS: solo cierra si nadie cambio el estado desde la lectura. Ya no se reescribe la fila
    // entera, asi que una edicion simultanea tampoco puede reabrirlo.
    const cerrado = await this.eventoRepository.cambiarEstado(evento.id, estadoAnterior, evento.estado);
    if (!cerrado) {
      throw new ConflictException('El evento ya esta cerrado');
    }
    return (await this.eventoRepository.findById(evento.id)) ?? evento;
  }
}

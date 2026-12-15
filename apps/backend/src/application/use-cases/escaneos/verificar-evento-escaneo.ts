import { ForbiddenException } from '@nestjs/common';
import { EventoEscaneadorRepositoryPort, EventoRepositoryPort } from '@application/ports/repositories.port';
import { EventoEntity } from '@domain/entities/evento.entity';
import { RolNombre } from '@domain/enums/rol.enum';
import { asegurarPropietario } from '@application/use-cases/eventos/politica-propiedad';

const ROLES_SIN_ASIGNACION = new Set<string>([RolNombre.ADMIN, RolNombre.SUPER_ADMIN]);

/**
 * Comun a entrada y salida: todo escaneo se hace en la puerta de un evento concreto.
 * Un admin puede escanear en cualquier evento; un creador, solo en los suyos; cualquier otro
 * rol solo en los eventos a los que esta asignado (denegar por defecto). Devuelve el evento,
 * o null si no existe; el llamador decide que responder si no existe o esta cerrado.
 */
export async function verificarEventoEscaneo(
  eventoId: string,
  actor: { escaneadorId: string; rol: string },
  eventoRepository: EventoRepositoryPort,
  eventoEscaneadorRepository: EventoEscaneadorRepositoryPort,
): Promise<EventoEntity | null> {
  if (actor.rol === RolNombre.CREADOR) {
    const evento = await eventoRepository.findById(eventoId);
    if (!evento) {
      throw new ForbiddenException('No tienes permiso sobre este evento');
    }
    asegurarPropietario(evento, { sub: actor.escaneadorId, rol: actor.rol });
    return evento;
  }

  if (!ROLES_SIN_ASIGNACION.has(actor.rol)) {
    const asignado = await eventoEscaneadorRepository.estaAsignado(eventoId, actor.escaneadorId);
    if (!asignado) {
      throw new ForbiddenException('No estas asignado a este evento');
    }
  }

  return eventoRepository.findById(eventoId);
}

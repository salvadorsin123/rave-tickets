import { ForbiddenException } from '@nestjs/common';
import { EventoEscaneadorRepositoryPort, EventoRepositoryPort } from '@application/ports/repositories.port';
import { EventoEntity } from '@domain/entities/evento.entity';
import { alcanceEscaneo, asegurarPropietario } from '@application/politicas/politica-acceso';

/**
 * Comun a entrada y salida: todo escaneo se hace en la puerta de un evento concreto.
 * Quien escanea donde lo decide alcanceEscaneo (politica-acceso.ts): el staff en cualquier
 * evento, un creador solo en los suyos y cualquier otro rol solo en los que esta asignado
 * (denegar por defecto). Devuelve el evento, o null si no existe; el llamador decide que
 * responder si no existe o esta cerrado.
 */
export async function verificarEventoEscaneo(
  eventoId: string,
  actor: { escaneadorId: string; rol: string },
  eventoRepository: EventoRepositoryPort,
  eventoEscaneadorRepository: EventoEscaneadorRepositoryPort,
): Promise<EventoEntity | null> {
  const alcance = alcanceEscaneo(actor);

  if (alcance === 'propios') {
    const evento = await eventoRepository.findById(eventoId);
    if (!evento) {
      throw new ForbiddenException('No tienes permiso sobre este evento');
    }
    asegurarPropietario(evento, { sub: actor.escaneadorId, rol: actor.rol });
    return evento;
  }

  if (alcance === 'asignados') {
    const asignado = await eventoEscaneadorRepository.estaAsignado(eventoId, actor.escaneadorId);
    if (!asignado) {
      throw new ForbiddenException('No estas asignado a este evento');
    }
  }

  return eventoRepository.findById(eventoId);
}

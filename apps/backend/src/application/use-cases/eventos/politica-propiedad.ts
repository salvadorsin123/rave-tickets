import { ForbiddenException } from '@nestjs/common';
import { EventoRepositoryPort } from '@application/ports/repositories.port';
import { EventoEntity } from '@domain/entities/evento.entity';
import { RolNombre } from '@domain/enums/rol.enum';

/** Quien ejecuta la accion. TokenPayload (el usuario de la sesion) cumple esta forma. */
export interface Actor {
  sub: string;
  rol: string;
}

// Staff de la plataforma: actua sobre cualquier evento.
const ROLES_SIN_PROPIEDAD = new Set<string>([RolNombre.ADMIN, RolNombre.SUPER_ADMIN]);

const MENSAJE = 'No tienes permiso sobre este evento';

/**
 * Politica de propiedad de un evento ("solo sobre lo propio" de la matriz de permisos): admin y
 * super_admin pasan; un creador solo si el evento es suyo; cualquier otro rol, nunca (denegar por
 * defecto). Se aplica en los casos de uso, no en los controladores, para que ninguna ruta nueva
 * que llame al caso de uso se la salte.
 */
export function asegurarPropietario(evento: EventoEntity, actor: Actor): void {
  if (ROLES_SIN_PROPIEDAD.has(actor.rol)) return;
  if (actor.rol === RolNombre.CREADOR && evento.creadoPorId === actor.sub) return;
  throw new ForbiddenException(MENSAJE);
}

/**
 * Igual que asegurarPropietario, para recursos que cuelgan de un evento (venta, boleto): solo
 * carga el evento si el actor no es staff. Un evento inexistente tambien es 403.
 */
export async function asegurarPropietarioDeEvento(
  eventoId: string,
  actor: Actor,
  eventoRepository: EventoRepositoryPort,
): Promise<void> {
  if (ROLES_SIN_PROPIEDAD.has(actor.rol)) return;
  const evento = await eventoRepository.findById(eventoId);
  if (!evento) {
    throw new ForbiddenException(MENSAJE);
  }
  asegurarPropietario(evento, actor);
}

/**
 * Alcance de un listado: undefined = todos los eventos (staff); el id del creador = solo los de
 * sus eventos. Cualquier otro rol no puede listar.
 */
export function creadorDelAlcance(actor: Actor): string | undefined {
  if (ROLES_SIN_PROPIEDAD.has(actor.rol)) return undefined;
  if (actor.rol === RolNombre.CREADOR) return actor.sub;
  throw new ForbiddenException(MENSAJE);
}

import { ForbiddenException } from '@nestjs/common';
import { EventoRepositoryPort, VentaRepositoryPort } from '@application/ports/repositories.port';
import { EventoEntity } from '@domain/entities/evento.entity';
import { RolNombre } from '@domain/enums/rol.enum';

/**
 * Politica de acceso: el UNICO lugar que decide "quien puede que" segun el rol del actor. Los
 * casos de uso y RolesGuard preguntan aqui en vez de comparar roles por su cuenta, para que una
 * regla nueva (p. ej. en S1, un creador no aprobado o suspendido) se aplique en todas partes a
 * la vez. Denegar por defecto: un rol que no aparece en una regla no pasa.
 *
 * El estado de la cuenta (activa, version de sesion y, desde S1, aprobacion del creador) no se
 * decide aqui sino en JwtAccessStrategy.validate, que ya carga el usuario en cada peticion.
 */

/** Quien ejecuta la accion. TokenPayload (el usuario de la sesion) cumple esta forma. */
export interface Actor {
  sub: string;
  rol: string;
}

// Staff de la plataforma: actua sobre cualquier evento.
const ROLES_STAFF = new Set<string>([RolNombre.ADMIN, RolNombre.SUPER_ADMIN]);

// Un super_admin satisface implicitamente cualquier endpoint que solo exija admin, sin
// tener que listar ambos roles en cada @Roles(...) de los controladores existentes.
const ROLES_EFECTIVOS: Record<RolNombre, RolNombre[]> = {
  [RolNombre.SUPER_ADMIN]: [RolNombre.SUPER_ADMIN, RolNombre.ADMIN],
  [RolNombre.ADMIN]: [RolNombre.ADMIN],
  [RolNombre.ESCANEADOR]: [RolNombre.ESCANEADOR],
  [RolNombre.CREADOR]: [RolNombre.CREADOR],
};

// La regla de quien regala boletos no debe depender de como este protegido el endpoint que
// llame al caso de uso. El creador solo llega a emitirlas en sus eventos (asegurarPropietario).
const ROLES_CORTESIA = new Set<string>([RolNombre.ADMIN, RolNombre.SUPER_ADMIN, RolNombre.CREADOR]);

const MENSAJE = 'No tienes permiso sobre este evento';

/** true si el rol cumple alguno de los exigidos por @Roles(...), con la jerarquia de arriba. */
export function satisfaceRoles(rol: string, rolesRequeridos: string[]): boolean {
  const efectivos: string[] = ROLES_EFECTIVOS[rol as RolNombre] ?? [rol];
  return rolesRequeridos.some((requerido) => efectivos.includes(requerido));
}

/** Admin o super_admin: actua sobre cualquier evento sin comprobar propiedad. */
export function esStaff(actor: Pick<Actor, 'rol'>): boolean {
  return ROLES_STAFF.has(actor.rol);
}

/** Solo el super_admin ve lo que es de toda la plataforma (p. ej. la actividad del dashboard). */
export function esSuperAdmin(actor: Pick<Actor, 'rol'>): boolean {
  return actor.rol === RolNombre.SUPER_ADMIN;
}

/**
 * Politica de propiedad de un evento ("solo sobre lo propio" de la matriz de permisos): admin y
 * super_admin pasan; un creador solo si el evento es suyo; cualquier otro rol, nunca (denegar por
 * defecto). Se aplica en los casos de uso, no en los controladores, para que ninguna ruta nueva
 * que llame al caso de uso se la salte.
 */
export function asegurarPropietario(evento: EventoEntity, actor: Actor): void {
  if (esStaff(actor)) return;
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
  if (esStaff(actor)) return;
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
export function alcanceEventos(actor: Actor): string | undefined {
  if (esStaff(actor)) return undefined;
  if (actor.rol === RolNombre.CREADOR) return actor.sub;
  throw new ForbiddenException(MENSAJE);
}

/**
 * En que eventos puede escanear el actor: el staff, en todos; un creador, en los suyos; cualquier
 * otro rol, solo en los que esta asignado (denegar por defecto).
 */
export type AlcanceEscaneo = 'todos' | 'propios' | 'asignados';

export function alcanceEscaneo(actor: Pick<Actor, 'rol'>): AlcanceEscaneo {
  if (esStaff(actor)) return 'todos';
  if (actor.rol === RolNombre.CREADOR) return 'propios';
  return 'asignados';
}

/** Solo un administrador o el creador del evento emite cortesias (boletos sin cobro). */
export function asegurarPuedeEmitirCortesia(actor: Pick<Actor, 'rol'>): void {
  if (!ROLES_CORTESIA.has(actor.rol)) {
    throw new ForbiddenException('Solo un administrador o el creador del evento puede emitir cortesias');
  }
}

/**
 * El PDF lleva el QR en claro: el creador solo descarga los de su propia taquilla, no los que
 * vendio un admin (o, desde S3, una compra en linea), aunque sean de su evento. Va despues de
 * asegurarPropietarioDeEvento; solo carga la venta si el actor no es staff.
 */
export async function asegurarPuedeDescargarPdf(
  ventaId: string,
  actor: Actor,
  ventaRepository: VentaRepositoryPort,
): Promise<void> {
  if (esStaff(actor)) return;
  const venta = await ventaRepository.findById(ventaId);
  if (venta?.registradoPorId !== actor.sub) {
    throw new ForbiddenException('Solo puedes descargar los boletos que vendiste en tu taquilla');
  }
}

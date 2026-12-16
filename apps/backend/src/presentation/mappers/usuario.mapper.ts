import { UsuarioEntity } from '@domain/entities/usuario.entity';
import { RolNombre } from '@domain/enums/rol.enum';

/** Respuesta de un usuario (escaneadores y administradores). */
export interface UsuarioResponse {
  id: string;
  nombre: string;
  email: string;
  rol: RolNombre;
  activo: boolean;
}

/** Lista explicita de campos: nunca passwordHash, rolId ni tokenVersion. */
export function aUsuarioResponse(usuario: UsuarioEntity): UsuarioResponse {
  return {
    id: usuario.id,
    nombre: usuario.nombre,
    email: usuario.email,
    rol: usuario.rolNombre,
    activo: usuario.activo,
  };
}

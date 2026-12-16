import { BitacoraAuditoriaEntity } from '@domain/entities/bitacora-auditoria.entity';

/** Respuesta de un registro de la bitacora (GET /auditoria, solo super_admin). */
export interface BitacoraResponse {
  id: string;
  usuarioId: string | null;
  accion: string;
  entidadAfectada: string;
  entidadId: string | null;
  detalles: string | null;
  fechaHora: Date;
  ipAddress: string | null;
  usuarioNombre: string | null;
  usuarioEmail: string | null;
}

/** Lista explicita de campos: un campo nuevo de la entidad no se expone hasta agregarlo aqui. */
export function aBitacoraResponse(registro: BitacoraAuditoriaEntity): BitacoraResponse {
  return {
    id: registro.id,
    usuarioId: registro.usuarioId,
    accion: registro.accion,
    entidadAfectada: registro.entidadAfectada,
    entidadId: registro.entidadId,
    detalles: registro.detalles,
    fechaHora: registro.fechaHora,
    ipAddress: registro.ipAddress,
    usuarioNombre: registro.usuarioNombre,
    usuarioEmail: registro.usuarioEmail,
  };
}

import { EventoEntity } from '@domain/entities/evento.entity';
import { EstadoEvento } from '@domain/enums/estado-evento.enum';

/**
 * Respuesta de un evento en el panel (admin o creador dueno) y en el selector de la puerta.
 * logoUrl/imagenFondoUrl son claves del bucket que el formulario de edicion reenvia tal cual;
 * la imagen se sirve por GET /eventos/:id/logo y /fondo. El catalogo publico de S1 necesitara
 * su propio mapper con menos campos, no este.
 */
export interface EventoResponse {
  id: string;
  nombre: string;
  descripcion: string | null;
  fecha: Date;
  lugar: string | null;
  logoUrl: string | null;
  imagenFondoUrl: string | null;
  estado: EstadoEvento;
  precioBase: number | null;
  permiteReingreso: boolean;
  maxReingresos: number | null;
  creadoPorId: string;
  createdAt: Date;
  updatedAt: Date;
}

/** Lista explicita de campos: un campo nuevo de la entidad no se expone hasta agregarlo aqui. */
export function aEventoResponse(evento: EventoEntity): EventoResponse {
  return {
    id: evento.id,
    nombre: evento.nombre,
    descripcion: evento.descripcion,
    fecha: evento.fecha,
    lugar: evento.lugar,
    logoUrl: evento.logoUrl,
    imagenFondoUrl: evento.imagenFondoUrl,
    estado: evento.estado,
    precioBase: evento.precioBase,
    permiteReingreso: evento.permiteReingreso,
    maxReingresos: evento.maxReingresos,
    creadoPorId: evento.creadoPorId,
    createdAt: evento.createdAt,
    updatedAt: evento.updatedAt,
  };
}

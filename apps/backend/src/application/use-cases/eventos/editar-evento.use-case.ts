import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  BITACORA_REPOSITORY,
  BitacoraRepositoryPort,
  ContextoAccion,
  EVENTO_REPOSITORY,
  EventoRepositoryPort,
} from '@application/ports/repositories.port';
import { EditarEventoDto } from '@application/dtos/eventos.dto';
import { EventoEntity } from '@domain/entities/evento.entity';
import { asegurarPropietario } from '@application/politicas/politica-acceso';

@Injectable()
export class EditarEventoUseCase {
  constructor(
    @Inject(EVENTO_REPOSITORY) private readonly eventoRepository: EventoRepositoryPort,
    @Inject(BITACORA_REPOSITORY) private readonly bitacoraRepository: BitacoraRepositoryPort,
  ) {}

  async execute(
    eventoId: string,
    dto: EditarEventoDto,
    contexto: ContextoAccion & { rol: string },
  ): Promise<EventoEntity> {
    const evento = await this.eventoRepository.findById(eventoId);
    if (!evento) {
      throw new NotFoundException('Evento no encontrado');
    }
    asegurarPropietario(evento, { sub: contexto.ejecutadoPorId, rol: contexto.rol });
    const precioAnterior = evento.precioBase;

    if (dto.nombre !== undefined) evento.nombre = dto.nombre;
    if (dto.descripcion !== undefined) evento.descripcion = dto.descripcion;
    if (dto.fecha !== undefined) evento.fecha = new Date(dto.fecha);
    if (dto.lugar !== undefined) evento.lugar = dto.lugar;
    if (dto.logoUrl !== undefined) evento.logoUrl = dto.logoUrl;
    if (dto.imagenFondoUrl !== undefined) evento.imagenFondoUrl = dto.imagenFondoUrl;
    if (dto.precioBase !== undefined) evento.precioBase = dto.precioBase;
    // permiteReingreso es NOT NULL: un null se ignora. maxReingresos en null quita el limite.
    if (dto.permiteReingreso != null) evento.permiteReingreso = dto.permiteReingreso;
    if (dto.maxReingresos !== undefined) evento.maxReingresos = dto.maxReingresos;
    evento.updatedAt = new Date();

    const actualizado = await this.eventoRepository.update(evento);

    // El precio fija lo que se cobra en cada venta (V-10): bajarlo, vender y restaurarlo no
    // debe quedar solo como un "PATCH /eventos/:id" generico sin valores (V-28).
    if (evento.precioBase !== precioAnterior) {
      await this.bitacoraRepository.registrar({
        usuarioId: contexto.ejecutadoPorId,
        accion: 'EVENTO_PRECIO_CAMBIADO',
        entidadAfectada: 'Evento',
        entidadId: evento.id,
        detalles: `precioBase: ${precioATexto(precioAnterior)} -> ${precioATexto(evento.precioBase)}`,
        ipAddress: contexto.ipAddress,
      });
    }

    return actualizado;
  }
}

function precioATexto(precio: number | null): string {
  return precio === null ? 'sin precio' : String(precio);
}

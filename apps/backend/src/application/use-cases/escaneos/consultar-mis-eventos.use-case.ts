import { Inject, Injectable } from '@nestjs/common';
import {
  EVENTO_ESCANEADOR_REPOSITORY,
  EVENTO_REPOSITORY,
  EventoEscaneadorRepositoryPort,
  EventoRepositoryPort,
} from '@application/ports/repositories.port';
import { EventoEntity } from '@domain/entities/evento.entity';
import { EstadoEvento } from '@domain/enums/estado-evento.enum';
import { RolNombre } from '@domain/enums/rol.enum';

/**
 * Eventos activos en los que el usuario puede escanear: un admin, todos; un creador, los suyos;
 * cualquier otro rol, solo aquellos a los que esta asignado.
 */
@Injectable()
export class ConsultarMisEventosUseCase {
  constructor(
    @Inject(EVENTO_REPOSITORY) private readonly eventoRepository: EventoRepositoryPort,
    @Inject(EVENTO_ESCANEADOR_REPOSITORY)
    private readonly eventoEscaneadorRepository: EventoEscaneadorRepositoryPort,
  ) {}

  async execute(usuarioId: string, rol: string): Promise<EventoEntity[]> {
    const activos = await this.eventoRepository.findAll({ estado: EstadoEvento.ACTIVO });
    if (rol === RolNombre.ADMIN || rol === RolNombre.SUPER_ADMIN) {
      return activos;
    }
    if (rol === RolNombre.CREADOR) {
      return activos.filter((evento) => evento.creadoPorId === usuarioId);
    }

    const asignados = new Set(await this.eventoEscaneadorRepository.findEventoIds(usuarioId));
    return activos.filter((evento) => asignados.has(evento.id));
  }
}

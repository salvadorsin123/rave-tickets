import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  EVENTO_ESCANEADOR_REPOSITORY,
  EVENTO_REPOSITORY,
  EventoEscaneadorRepositoryPort,
  EventoRepositoryPort,
  USUARIO_REPOSITORY,
  UsuarioRepositoryPort,
} from '@application/ports/repositories.port';
import { Actor, asegurarPropietario } from '@application/politicas/politica-acceso';

/** Consulta y reemplaza la lista de escaneadores asignados a un evento. */
@Injectable()
export class AsignarEscaneadoresUseCase {
  constructor(
    @Inject(EVENTO_REPOSITORY) private readonly eventoRepository: EventoRepositoryPort,
    @Inject(EVENTO_ESCANEADOR_REPOSITORY)
    private readonly eventoEscaneadorRepository: EventoEscaneadorRepositoryPort,
    @Inject(USUARIO_REPOSITORY) private readonly usuarioRepository: UsuarioRepositoryPort,
  ) {}

  async listar(eventoId: string, actor: Actor): Promise<{ escaneadorIds: string[] }> {
    await this.asegurarEvento(eventoId, actor);
    return { escaneadorIds: await this.eventoEscaneadorRepository.findEscaneadorIds(eventoId) };
  }

  async execute(
    eventoId: string,
    escaneadorIds: string[],
    actor: Actor,
  ): Promise<{ escaneadorIds: string[] }> {
    await this.asegurarEvento(eventoId, actor);

    const ids = [...new Set(escaneadorIds)];
    const usuarios = await Promise.all(ids.map((id) => this.usuarioRepository.findById(id)));
    usuarios.forEach((usuario, i) => {
      if (!usuario || !usuario.activo || !usuario.esEscaneador()) {
        throw new BadRequestException(`El usuario ${ids[i]} no es un escaneador activo`);
      }
    });

    await this.eventoEscaneadorRepository.reemplazar(eventoId, ids);
    return { escaneadorIds: ids };
  }

  private async asegurarEvento(eventoId: string, actor: Actor): Promise<void> {
    const evento = await this.eventoRepository.findById(eventoId);
    if (!evento) {
      throw new NotFoundException('Evento no encontrado');
    }
    asegurarPropietario(evento, actor);
  }
}

import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { USUARIO_REPOSITORY, UsuarioRepositoryPort } from '@application/ports/repositories.port';

/**
 * Logout del lado del servidor: los JWT no se pueden borrar, asi que se incrementa
 * tokenVersion y todo access/refresh ya emitido deja de validar. Como la version es por
 * usuario, cierra la sesion en todos sus dispositivos, no solo en el actual.
 */
@Injectable()
export class CerrarSesionUseCase {
  constructor(@Inject(USUARIO_REPOSITORY) private readonly usuarioRepository: UsuarioRepositoryPort) {}

  async execute(usuarioId: string): Promise<void> {
    const usuario = await this.usuarioRepository.findById(usuarioId);
    if (!usuario) {
      throw new NotFoundException('Usuario no encontrado');
    }

    usuario.invalidarSesiones();
    await this.usuarioRepository.update(usuario);
  }
}

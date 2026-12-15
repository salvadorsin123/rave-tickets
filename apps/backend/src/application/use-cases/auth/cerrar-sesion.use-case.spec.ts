import { NotFoundException } from '@nestjs/common';
import { CerrarSesionUseCase } from './cerrar-sesion.use-case';
import { UsuarioEntity } from '@domain/entities/usuario.entity';
import { RolNombre } from '@domain/enums/rol.enum';
import { UsuarioRepositoryPort } from '@application/ports/repositories.port';

describe('CerrarSesionUseCase', () => {
  let usuarioRepository: jest.Mocked<UsuarioRepositoryPort>;
  let useCase: CerrarSesionUseCase;

  beforeEach(() => {
    usuarioRepository = {
      findById: jest.fn(),
      findByEmail: jest.fn(),
      findAllByRol: jest.fn(),
      create: jest.fn(),
      actualizarDatos: jest.fn(),
      cambiarPassword: jest.fn(),
      desactivar: jest.fn(),
      reactivar: jest.fn(),
      invalidarSesiones: jest.fn(),
      cambiarRol: jest.fn(),
    };
    useCase = new CerrarSesionUseCase(usuarioRepository);
  });

  it('incrementa tokenVersion para revocar el access y el refresh ya emitidos', async () => {
    usuarioRepository.findById.mockResolvedValue(
      new UsuarioEntity(
        'usuario-1',
        'Ana',
        'ana@rave.local',
        'hash',
        'rol-1',
        RolNombre.ADMIN,
        true,
        new Date(),
        new Date(),
        7,
      ),
    );

    await useCase.execute('usuario-1');

    // Incremento atomico en la BD (P-02): no reescribe la version leida (7) + 1.
    expect(usuarioRepository.invalidarSesiones).toHaveBeenCalledWith('usuario-1');
  });

  it('lanza NotFoundException si el usuario ya no existe', async () => {
    usuarioRepository.findById.mockResolvedValue(null);

    await expect(useCase.execute('usuario-x')).rejects.toBeInstanceOf(NotFoundException);
    expect(usuarioRepository.invalidarSesiones).not.toHaveBeenCalled();
  });
});

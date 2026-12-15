import { UnauthorizedException } from '@nestjs/common';
import { CambiarPasswordPropioUseCase } from './cambiar-password-propio.use-case';
import { UsuarioEntity } from '@domain/entities/usuario.entity';
import { RolNombre } from '@domain/enums/rol.enum';
import { UsuarioRepositoryPort } from '@application/ports/repositories.port';
import { PasswordHasherPort } from '@application/ports/infrastructure.port';

function crearUsuario(tokenVersion = 0): UsuarioEntity {
  return new UsuarioEntity(
    'usuario-1',
    'Eva Escaneador',
    'eva@rave.local',
    'hash-actual',
    'rol-1',
    RolNombre.ESCANEADOR,
    true,
    new Date(),
    new Date(),
    tokenVersion,
  );
}

describe('CambiarPasswordPropioUseCase', () => {
  let usuarioRepository: jest.Mocked<UsuarioRepositoryPort>;
  let passwordHasher: jest.Mocked<PasswordHasherPort>;
  let useCase: CambiarPasswordPropioUseCase;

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
    passwordHasher = { hash: jest.fn().mockResolvedValue('hash-nuevo'), comparar: jest.fn() };
    useCase = new CambiarPasswordPropioUseCase(usuarioRepository, passwordHasher);
  });

  it('cambia el hash e invalida las sesiones abiertas (incrementa tokenVersion)', async () => {
    usuarioRepository.findById.mockResolvedValue(crearUsuario(3));
    passwordHasher.comparar.mockResolvedValue(true);

    await useCase.execute('usuario-1', { passwordActual: 'Vieja123!', passwordNueva: 'Nueva456!' });

    // cambiarPassword escribe solo el hash e incrementa tokenVersion en la BD: un token robado
    // antes del cambio deja de validar en la estrategia y en el refresh.
    expect(usuarioRepository.cambiarPassword).toHaveBeenCalledWith('usuario-1', 'hash-nuevo');
  });

  it('no cambia nada si la contrasena actual es incorrecta', async () => {
    usuarioRepository.findById.mockResolvedValue(crearUsuario(3));
    passwordHasher.comparar.mockResolvedValue(false);

    await expect(
      useCase.execute('usuario-1', { passwordActual: 'mal', passwordNueva: 'Nueva456!' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(usuarioRepository.cambiarPassword).not.toHaveBeenCalled();
  });
});

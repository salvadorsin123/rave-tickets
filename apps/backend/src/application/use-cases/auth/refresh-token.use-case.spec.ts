import { UnauthorizedException } from '@nestjs/common';
import { RefreshTokenUseCase } from './refresh-token.use-case';
import { UsuarioEntity } from '@domain/entities/usuario.entity';
import { RolNombre } from '@domain/enums/rol.enum';
import { UsuarioRepositoryPort } from '@application/ports/repositories.port';
import { TokenServicePort } from '@application/ports/infrastructure.port';

describe('RefreshTokenUseCase', () => {
  let usuarioRepository: jest.Mocked<UsuarioRepositoryPort>;
  let tokenService: jest.Mocked<TokenServicePort>;
  let useCase: RefreshTokenUseCase;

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
    tokenService = {
      generarAccessToken: jest.fn().mockReturnValue('access-nuevo'),
      generarRefreshToken: jest.fn(),
      verificarRefreshToken: jest.fn(),
    };
    useCase = new RefreshTokenUseCase(usuarioRepository, tokenService);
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
        2,
      ),
    );
  });

  it('rechaza un refresh emitido con un tokenVersion anterior (logout o cambio de contrasena)', async () => {
    tokenService.verificarRefreshToken.mockReturnValue({
      sub: 'usuario-1',
      rol: RolNombre.ADMIN,
      tokenVersion: 1,
    });

    await expect(useCase.execute('refresh-viejo')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tokenService.generarAccessToken).not.toHaveBeenCalled();
  });

  it('emite un access nuevo si el tokenVersion coincide', async () => {
    tokenService.verificarRefreshToken.mockReturnValue({
      sub: 'usuario-1',
      rol: RolNombre.ADMIN,
      tokenVersion: 2,
    });

    await expect(useCase.execute('refresh-vigente')).resolves.toEqual({ accessToken: 'access-nuevo' });
  });
});

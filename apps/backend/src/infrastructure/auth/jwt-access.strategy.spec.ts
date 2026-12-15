import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtAccessStrategy } from './jwt-access.strategy';
import { UsuarioEntity } from '@domain/entities/usuario.entity';
import { RolNombre } from '@domain/enums/rol.enum';
import { UsuarioRepositoryPort } from '@application/ports/repositories.port';

describe('JwtAccessStrategy', () => {
  let usuarioRepository: jest.Mocked<UsuarioRepositoryPort>;
  let strategy: JwtAccessStrategy;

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
    const configService = { getOrThrow: () => 'secreto-de-prueba' } as unknown as ConfigService;
    strategy = new JwtAccessStrategy(configService, usuarioRepository);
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

  it('rechaza un access emitido con un tokenVersion anterior (logout o cambio de contrasena)', async () => {
    await expect(
      strategy.validate({ sub: 'usuario-1', rol: RolNombre.ADMIN, tokenVersion: 1 }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('acepta el access si el tokenVersion coincide', async () => {
    await expect(
      strategy.validate({ sub: 'usuario-1', rol: RolNombre.ADMIN, tokenVersion: 2 }),
    ).resolves.toEqual({
      sub: 'usuario-1',
      rol: RolNombre.ADMIN,
      tokenVersion: 2,
    });
  });
});

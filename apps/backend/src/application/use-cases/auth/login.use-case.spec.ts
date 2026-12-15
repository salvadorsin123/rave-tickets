import { UnauthorizedException } from '@nestjs/common';
import { LoginUseCase } from './login.use-case';
import { UsuarioEntity } from '@domain/entities/usuario.entity';
import { RolNombre } from '@domain/enums/rol.enum';
import { BitacoraRepositoryPort, UsuarioRepositoryPort } from '@application/ports/repositories.port';
import { PasswordHasherPort, TokenServicePort } from '@application/ports/infrastructure.port';

function crearUsuario(activo = true): UsuarioEntity {
  return new UsuarioEntity(
    'usuario-1',
    'Ana Admin',
    'ana@rave.local',
    'hash-almacenado',
    'rol-1',
    RolNombre.ADMIN,
    activo,
    new Date(),
    new Date(),
  );
}

describe('LoginUseCase', () => {
  let usuarioRepository: jest.Mocked<UsuarioRepositoryPort>;
  let passwordHasher: jest.Mocked<PasswordHasherPort>;
  let tokenService: jest.Mocked<TokenServicePort>;
  let bitacoraRepository: jest.Mocked<BitacoraRepositoryPort>;
  let useCase: LoginUseCase;

  beforeEach(() => {
    usuarioRepository = {
      findById: jest.fn(),
      findByEmail: jest.fn(),
      findAllByRol: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      cambiarRol: jest.fn(),
    };
    passwordHasher = { hash: jest.fn(), comparar: jest.fn() };
    tokenService = {
      generarAccessToken: jest.fn().mockReturnValue('access-token'),
      generarRefreshToken: jest.fn().mockReturnValue('refresh-token'),
      verificarRefreshToken: jest.fn(),
    };
    bitacoraRepository = { registrar: jest.fn(), findAll: jest.fn() };

    useCase = new LoginUseCase(usuarioRepository, passwordHasher, tokenService, bitacoraRepository);
  });

  it('lanza UnauthorizedException si el usuario no existe', async () => {
    usuarioRepository.findByEmail.mockResolvedValue(null);

    await expect(
      useCase.execute({ email: 'no-existe@rave.local', password: 'x' }, null),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('lanza UnauthorizedException si el usuario esta inactivo', async () => {
    usuarioRepository.findByEmail.mockResolvedValue(crearUsuario(false));

    await expect(useCase.execute({ email: 'ana@rave.local', password: 'x' }, null)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  // Sin la comparacion, el 401 de un correo inexistente salia antes de bcrypt (~7 ms frente a
  // ~220 ms) y el tiempo de respuesta revelaba que correos son cuentas activas (V-11).
  it('compara igualmente contra un hash fijo si el usuario no existe', async () => {
    usuarioRepository.findByEmail.mockResolvedValue(null);
    passwordHasher.comparar.mockResolvedValue(false);

    await expect(
      useCase.execute({ email: 'no-existe@rave.local', password: 'x' }, null),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(passwordHasher.comparar).toHaveBeenCalledTimes(1);
    expect(passwordHasher.comparar).toHaveBeenCalledWith('x', expect.stringMatching(/^\$2[aby]\$12\$.{53}$/));
  });

  it('compara igualmente contra un hash fijo si el usuario esta inactivo, sin usar el suyo', async () => {
    usuarioRepository.findByEmail.mockResolvedValue(crearUsuario(false));
    passwordHasher.comparar.mockResolvedValue(true);

    await expect(useCase.execute({ email: 'ana@rave.local', password: 'x' }, null)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(passwordHasher.comparar).toHaveBeenCalledTimes(1);
    expect(passwordHasher.comparar).not.toHaveBeenCalledWith('x', 'hash-almacenado');
    expect(tokenService.generarAccessToken).not.toHaveBeenCalled();
  });

  it('lanza UnauthorizedException si la contrasena no coincide', async () => {
    usuarioRepository.findByEmail.mockResolvedValue(crearUsuario());
    passwordHasher.comparar.mockResolvedValue(false);

    await expect(
      useCase.execute({ email: 'ana@rave.local', password: 'incorrecta' }, null),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('devuelve tokens y datos del usuario cuando las credenciales son validas', async () => {
    usuarioRepository.findByEmail.mockResolvedValue(crearUsuario());
    passwordHasher.comparar.mockResolvedValue(true);

    const resultado = await useCase.execute({ email: 'ana@rave.local', password: 'correcta' }, '127.0.0.1');

    expect(resultado.accessToken).toBe('access-token');
    expect(resultado.refreshToken).toBe('refresh-token');
    expect(resultado.usuario).toEqual({
      id: 'usuario-1',
      nombre: 'Ana Admin',
      email: 'ana@rave.local',
      rol: RolNombre.ADMIN,
    });
    expect(tokenService.generarAccessToken).toHaveBeenCalledWith({
      sub: 'usuario-1',
      rol: RolNombre.ADMIN,
      tokenVersion: 0,
    });
    expect(bitacoraRepository.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        usuarioId: 'usuario-1',
        accion: 'LOGIN',
        ipAddress: '127.0.0.1',
      }),
    );
  });
});

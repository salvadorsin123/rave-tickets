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
      actualizarDatos: jest.fn(),
      cambiarPassword: jest.fn(),
      desactivar: jest.fn(),
      reactivar: jest.fn(),
      invalidarSesiones: jest.fn(),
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

  // Sin esto la fuerza bruta no dejaba rastro: los 401 se lanzaban antes de registrar (V-17).
  it('registra LOGIN_FALLIDO con el correo y la IP, sin la contrasena, si la contrasena no coincide', async () => {
    usuarioRepository.findByEmail.mockResolvedValue(crearUsuario());
    passwordHasher.comparar.mockResolvedValue(false);

    await expect(
      useCase.execute({ email: 'ana@rave.local', password: 'secreta-123' }, '203.0.113.7'),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(bitacoraRepository.registrar).toHaveBeenCalledTimes(1);
    const registro = bitacoraRepository.registrar.mock.calls[0][0];
    expect(registro).toEqual(
      expect.objectContaining({
        usuarioId: null,
        accion: 'LOGIN_FALLIDO',
        entidadAfectada: 'Usuario',
        entidadId: 'usuario-1',
        ipAddress: '203.0.113.7',
      }),
    );
    expect(registro.detalles).toContain('ana@rave.local');
    expect(JSON.stringify(registro)).not.toContain('secreta-123');
  });

  it('registra LOGIN_FALLIDO tambien si el correo no existe, despues de la comparacion fija', async () => {
    usuarioRepository.findByEmail.mockResolvedValue(null);
    passwordHasher.comparar.mockResolvedValue(false);

    await expect(
      useCase.execute({ email: 'no-existe@rave.local', password: 'secreta-123' }, '203.0.113.7'),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(bitacoraRepository.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'LOGIN_FALLIDO', entidadId: null, ipAddress: '203.0.113.7' }),
    );
    // El tiempo sigue siendo constante: misma comparacion bcrypt y el mismo registro que con
    // una contrasena erronea, en el mismo orden.
    expect(passwordHasher.comparar.mock.invocationCallOrder[0]).toBeLessThan(
      bitacoraRepository.registrar.mock.invocationCallOrder[0],
    );
  });

  it('trunca el correo intentado a 100 caracteres', async () => {
    usuarioRepository.findByEmail.mockResolvedValue(null);
    passwordHasher.comparar.mockResolvedValue(false);
    const largo = `${'a'.repeat(300)}@rave.local`;

    await expect(useCase.execute({ email: largo, password: 'x' }, null)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    const { detalles } = bitacoraRepository.registrar.mock.calls[0][0];
    expect(detalles).toContain('a'.repeat(100));
    expect(detalles).not.toContain('a'.repeat(101));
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

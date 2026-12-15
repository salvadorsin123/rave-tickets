import { ConflictException } from '@nestjs/common';
import { EditarUsuarioUseCase } from './editar-usuario.use-case';
import { UsuarioEntity } from '@domain/entities/usuario.entity';
import { RolNombre } from '@domain/enums/rol.enum';
import {
  BitacoraRepositoryPort,
  ContextoAccionSobreUsuario,
  UsuarioRepositoryPort,
} from '@application/ports/repositories.port';

function crearUsuario(id: string, email = `${id}@rave.local`): UsuarioEntity {
  return new UsuarioEntity(
    id,
    'Nombre',
    email,
    'hash',
    'rol-1',
    RolNombre.ADMIN,
    true,
    new Date(),
    new Date(),
  );
}

const contexto: ContextoAccionSobreUsuario = {
  ejecutadoPorId: 'super-1',
  ipAddress: null,
  rolesPermitidos: [RolNombre.ADMIN],
};

describe('EditarUsuarioUseCase', () => {
  let usuarioRepository: jest.Mocked<UsuarioRepositoryPort>;
  let bitacoraRepository: jest.Mocked<BitacoraRepositoryPort>;
  let useCase: EditarUsuarioUseCase;

  beforeEach(() => {
    usuarioRepository = {
      findById: jest.fn(),
      findByEmail: jest.fn(),
      findAllByRol: jest.fn(),
      create: jest.fn(),
      actualizarDatos: jest
        .fn()
        .mockImplementation((id: string, datos: { email?: string }) =>
          Promise.resolve(crearUsuario(id, datos.email ?? `${id}@rave.local`)),
        ),
      cambiarPassword: jest.fn(),
      desactivar: jest.fn(),
      reactivar: jest.fn(),
      invalidarSesiones: jest.fn(),
      cambiarRol: jest.fn(),
    };
    bitacoraRepository = { registrar: jest.fn(), findAll: jest.fn() };
    useCase = new EditarUsuarioUseCase(usuarioRepository, bitacoraRepository);
  });

  it('rechaza con 409 un email que ya pertenece a otro usuario, sin escribir', async () => {
    usuarioRepository.findById.mockResolvedValue(crearUsuario('admin-1'));
    usuarioRepository.findByEmail.mockResolvedValue(crearUsuario('admin-2', 'ocupado@rave.local'));

    await expect(
      useCase.execute('admin-1', { email: 'ocupado@rave.local' }, contexto),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(usuarioRepository.actualizarDatos).not.toHaveBeenCalled();
    expect(bitacoraRepository.registrar).not.toHaveBeenCalled();
  });

  it('permite cambiar a un email libre', async () => {
    usuarioRepository.findById.mockResolvedValue(crearUsuario('admin-1'));
    usuarioRepository.findByEmail.mockResolvedValue(null);

    const actualizado = await useCase.execute('admin-1', { email: 'nuevo@rave.local' }, contexto);

    expect(actualizado.email).toBe('nuevo@rave.local');
    expect(usuarioRepository.actualizarDatos).toHaveBeenCalledTimes(1);
  });

  it('permite reenviar el mismo email del usuario', async () => {
    usuarioRepository.findById.mockResolvedValue(crearUsuario('admin-1'));
    usuarioRepository.findByEmail.mockResolvedValue(crearUsuario('admin-1'));

    await useCase.execute('admin-1', { email: 'admin-1@rave.local', nombre: 'Otro' }, contexto);

    expect(usuarioRepository.actualizarDatos).toHaveBeenCalledTimes(1);
  });

  // P-02: solo se mandan nombre y email; ni el hash ni activo ni tokenVersion leidos antes.
  it('escribe solo nombre y email, sin la entidad leida', async () => {
    usuarioRepository.findById.mockResolvedValue(crearUsuario('admin-1'));
    usuarioRepository.findByEmail.mockResolvedValue(null);

    await useCase.execute('admin-1', { nombre: 'Otro' }, contexto);

    expect(usuarioRepository.actualizarDatos).toHaveBeenCalledWith('admin-1', {
      nombre: 'Otro',
      email: undefined,
    });
  });
});

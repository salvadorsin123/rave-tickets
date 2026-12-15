import { ArgumentsHost, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { UsuarioPrismaRepository } from './usuario.prisma.repository';
import { PrismaService } from '../prisma.service';
import { UsuarioEntity } from '@domain/entities/usuario.entity';
import { RolNombre } from '@domain/enums/rol.enum';
import { ReglaDeNegocioError } from '@domain/errors/regla-de-negocio.error';
import { HttpExceptionFilter } from '@presentation/filters/http-exception.filter';

function violacionUnica(campo: string): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(`Unique constraint failed on the fields: (\`${campo}\`)`, {
    code: 'P2002',
    clientVersion: 'test',
    meta: { target: [campo] },
  });
}

// Status HTTP con el que el filtro global responderia a ese error.
function statusTrasFiltro(error: unknown): number {
  const status = jest.fn().mockReturnValue({ json: jest.fn() });
  const host = {
    switchToHttp: () => ({ getResponse: () => ({ status }), getRequest: () => ({ url: '/prueba' }) }),
  } as unknown as ArgumentsHost;
  new HttpExceptionFilter().catch(error, host);
  return status.mock.calls[0][0] as number;
}

const usuario = new UsuarioEntity(
  'admin-1',
  'Nombre',
  'ocupado@rave.local',
  'hash',
  'rol-1',
  RolNombre.ADMIN,
  true,
  new Date(),
  new Date(),
);

describe('UsuarioPrismaRepository (email duplicado por carrera)', () => {
  let prisma: {
    rol: { findUniqueOrThrow: jest.Mock };
    usuario: { create: jest.Mock; update: jest.Mock };
  };
  let repository: UsuarioPrismaRepository;

  beforeEach(() => {
    prisma = {
      rol: { findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'rol-1', nombre: RolNombre.ADMIN }) },
      usuario: { create: jest.fn(), update: jest.fn() },
    };
    repository = new UsuarioPrismaRepository(prisma as unknown as PrismaService);
  });

  it('create: el P2002 del email se traduce a regla de negocio y termina en 409', async () => {
    prisma.usuario.create.mockRejectedValue(violacionUnica('email'));

    const error = await repository
      .create({ nombre: 'N', email: 'ocupado@rave.local', passwordHash: 'h', rolNombre: RolNombre.ADMIN })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ReglaDeNegocioError);
    expect(statusTrasFiltro(error)).toBe(HttpStatus.CONFLICT);
  });

  it('update: el P2002 del email se traduce a regla de negocio y termina en 409', async () => {
    prisma.usuario.update.mockRejectedValue(violacionUnica('email'));

    const error = await repository.update(usuario).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ReglaDeNegocioError);
    expect(statusTrasFiltro(error)).toBe(HttpStatus.CONFLICT);
  });

  it('otros errores de Prisma se propagan tal cual', async () => {
    const otro = violacionUnica('id');
    prisma.usuario.update.mockRejectedValue(otro);

    await expect(repository.update(usuario)).rejects.toBe(otro);
  });
});

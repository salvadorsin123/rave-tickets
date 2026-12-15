import { Injectable } from '@nestjs/common';
import { Prisma, Rol as RolRow, Usuario as UsuarioRow } from '@prisma/client';
import { CrearUsuarioData, UsuarioRepositoryPort } from '@application/ports/repositories.port';
import { UsuarioEntity } from '@domain/entities/usuario.entity';
import { RolNombre } from '@domain/enums/rol.enum';
import { ReglaDeNegocioError } from '@domain/errors/regla-de-negocio.error';
import { PrismaService } from '../prisma.service';

type UsuarioConRol = UsuarioRow & { rol: RolRow };

@Injectable()
export class UsuarioPrismaRepository implements UsuarioRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string): Promise<UsuarioEntity | null> {
    const row = await this.prisma.usuario.findUnique({ where: { id }, include: { rol: true } });
    return row ? this.toDomain(row) : null;
  }

  async findByEmail(email: string): Promise<UsuarioEntity | null> {
    const row = await this.prisma.usuario.findUnique({ where: { email }, include: { rol: true } });
    return row ? this.toDomain(row) : null;
  }

  async findAllByRol(rolNombre: RolNombre): Promise<UsuarioEntity[]> {
    const rows = await this.prisma.usuario.findMany({
      where: { rol: { nombre: rolNombre } },
      include: { rol: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.toDomain(row));
  }

  async create(data: CrearUsuarioData): Promise<UsuarioEntity> {
    const rol = await this.prisma.rol.findUniqueOrThrow({ where: { nombre: data.rolNombre } });
    const row = await this.prisma.usuario
      .create({
        data: {
          nombre: data.nombre,
          email: data.email,
          passwordHash: data.passwordHash,
          rolId: rol.id,
        },
        include: { rol: true },
      })
      .catch((error: unknown) => this.traducirEmailDuplicado(error));
    return this.toDomain(row);
  }

  async actualizarDatos(
    usuarioId: string,
    datos: { nombre?: string; email?: string },
  ): Promise<UsuarioEntity> {
    // Solo nombre y email: reescribir passwordHash, activo o tokenVersion con lo leido antes
    // desharia un restablecimiento de contrasena o una desactivacion concurrentes.
    const row = await this.prisma.usuario
      .update({
        where: { id: usuarioId },
        data: { nombre: datos.nombre, email: datos.email },
        include: { rol: true },
      })
      .catch((error: unknown) => this.traducirEmailDuplicado(error));
    return this.toDomain(row);
  }

  async cambiarPassword(usuarioId: string, passwordHash: string): Promise<void> {
    // Cambiar la contrasena invalida las sesiones vigentes en la misma escritura.
    await this.prisma.usuario.update({
      where: { id: usuarioId },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });
  }

  async desactivar(usuarioId: string): Promise<void> {
    await this.prisma.usuario.update({
      where: { id: usuarioId },
      data: { activo: false, tokenVersion: { increment: 1 } },
    });
  }

  async reactivar(usuarioId: string): Promise<void> {
    await this.prisma.usuario.update({ where: { id: usuarioId }, data: { activo: true } });
  }

  async invalidarSesiones(usuarioId: string): Promise<void> {
    await this.prisma.usuario.update({
      where: { id: usuarioId },
      data: { tokenVersion: { increment: 1 } },
    });
  }

  async cambiarRol(usuarioId: string, nuevoRolNombre: RolNombre): Promise<UsuarioEntity> {
    const rol = await this.prisma.rol.findUniqueOrThrow({ where: { nombre: nuevoRolNombre } });
    const row = await this.prisma.usuario.update({
      where: { id: usuarioId },
      // Cambiar de rol tambien invalida las sesiones vigentes (el token viejo lleva el
      // rol anterior); el incremento atomico evita perder bumps concurrentes.
      data: { rolId: rol.id, tokenVersion: { increment: 1 } },
      include: { rol: true },
    });
    return this.toDomain(row);
  }

  // Los use-cases comprueban el correo antes de escribir, pero dos altas o ediciones
  // simultaneas pueden pasar ambas la comprobacion; el indice unico decide y aqui se
  // traduce a regla de negocio (409) en vez de dejar escapar el error de Prisma (500).
  private traducirEmailDuplicado(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002' &&
      String(error.meta?.target).includes('email')
    ) {
      throw new ReglaDeNegocioError('Ya existe un usuario con ese correo');
    }
    throw error;
  }

  private toDomain(row: UsuarioConRol): UsuarioEntity {
    return new UsuarioEntity(
      row.id,
      row.nombre,
      row.email,
      row.passwordHash,
      row.rolId,
      row.rol.nombre as RolNombre,
      row.activo,
      row.createdAt,
      row.updatedAt,
      row.tokenVersion,
    );
  }
}

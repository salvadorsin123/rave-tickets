import { Injectable } from '@nestjs/common';
import { EventoEscaneadorRepositoryPort } from '@application/ports/repositories.port';
import { PrismaService } from '../prisma.service';

@Injectable()
export class EventoEscaneadorPrismaRepository implements EventoEscaneadorRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async findEscaneadorIds(eventoId: string): Promise<string[]> {
    const rows = await this.prisma.eventoEscaneador.findMany({
      where: { eventoId },
      select: { usuarioId: true },
    });
    return rows.map((row) => row.usuarioId);
  }

  async findEventoIds(usuarioId: string): Promise<string[]> {
    const rows = await this.prisma.eventoEscaneador.findMany({
      where: { usuarioId },
      select: { eventoId: true },
    });
    return rows.map((row) => row.eventoId);
  }

  async estaAsignado(eventoId: string, usuarioId: string): Promise<boolean> {
    const row = await this.prisma.eventoEscaneador.findUnique({
      where: { eventoId_usuarioId: { eventoId, usuarioId } },
      select: { eventoId: true },
    });
    return row !== null;
  }

  async reemplazar(eventoId: string, usuarioIds: string[]): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.eventoEscaneador.deleteMany({ where: { eventoId } }),
      this.prisma.eventoEscaneador.createMany({
        data: usuarioIds.map((usuarioId) => ({ eventoId, usuarioId })),
      }),
    ]);
  }
}

import { Injectable } from '@nestjs/common';
import { Escaneo as EscaneoRow } from '@prisma/client';
import {
  CrearEscaneoData,
  EscaneoRepositoryPort,
  FiltroEscaneos,
} from '@application/ports/repositories.port';
import { EscaneoEntity } from '@domain/entities/escaneo.entity';
import { ResultadoEscaneo } from '@domain/enums/resultado-escaneo.enum';
import { TipoEscaneo } from '@domain/enums/tipo-escaneo.enum';
import { clienteActual } from '../prisma-transaccion';
import { PrismaService } from '../prisma.service';

@Injectable()
export class EscaneoPrismaRepository implements EscaneoRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  /** Cliente de la transaccion en curso (TransaccionPort), o el normal fuera de una. */
  private db() {
    return clienteActual(this.prisma);
  }

  async create(data: CrearEscaneoData): Promise<EscaneoEntity> {
    const row = await this.db().escaneo.create({
      data: {
        boletoId: data.boletoId,
        escaneadorId: data.escaneadorId,
        personasIngresadasEnEsteEscaneo: data.personasIngresadasEnEsteEscaneo,
        resultado: data.resultado,
        tipo: data.tipo,
        ipAddress: data.ipAddress,
        deviceInfo: data.deviceInfo,
      },
    });
    return this.toDomain(row);
  }

  async findAll(filtro?: FiltroEscaneos): Promise<EscaneoEntity[]> {
    const rows = await this.prisma.escaneo.findMany({
      where: {
        escaneadorId: filtro?.escaneadorId,
        boletoId: filtro?.boletoId,
        ...(filtro?.eventoId ? { boleto: { eventoId: filtro.eventoId } } : {}),
      },
      orderBy: { fechaHora: 'desc' },
    });
    return rows.map((row) => this.toDomain(row));
  }

  async primerIngresoDe(boletoId: string): Promise<EscaneoEntity | null> {
    const row = await this.prisma.escaneo.findFirst({
      where: { boletoId, resultado: ResultadoEscaneo.VALIDO },
      orderBy: { fechaHora: 'asc' },
    });
    return row ? this.toDomain(row) : null;
  }

  async contarPorEscaneador(escaneadorId: string): Promise<number> {
    return this.prisma.escaneo.count({ where: { escaneadorId } });
  }

  async topEscaneadores(eventoId?: string, limite = 10): Promise<{ escaneadorId: string; total: number }[]> {
    const grupos = await this.prisma.escaneo.groupBy({
      by: ['escaneadorId'],
      where: eventoId ? { boleto: { eventoId } } : undefined,
      _count: { escaneadorId: true },
      orderBy: { _count: { escaneadorId: 'desc' } },
      take: limite,
    });
    return grupos.map((g) => ({ escaneadorId: g.escaneadorId, total: g._count.escaneadorId }));
  }

  private toDomain(row: EscaneoRow): EscaneoEntity {
    return new EscaneoEntity(
      row.id,
      row.boletoId,
      row.escaneadorId,
      row.personasIngresadasEnEsteEscaneo,
      row.resultado as ResultadoEscaneo,
      row.tipo as TipoEscaneo,
      row.fechaHora,
      row.ipAddress,
      row.deviceInfo,
    );
  }
}

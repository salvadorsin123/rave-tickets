import { Injectable } from '@nestjs/common';
import { Boleto as BoletoRow } from '@prisma/client';
import { BoletoRepositoryPort, CrearBoletoData, FiltroBoletos } from '@application/ports/repositories.port';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { ESTADOS_TERMINALES, EstadoBoleto } from '@domain/enums/estado-boleto.enum';
import { PrismaService } from '../prisma.service';

@Injectable()
export class BoletoPrismaRepository implements BoletoRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string): Promise<BoletoEntity | null> {
    const row = await this.prisma.boleto.findUnique({ where: { id } });
    return row ? this.toDomain(row) : null;
  }

  async findByVentaId(ventaId: string): Promise<BoletoEntity | null> {
    const row = await this.prisma.boleto.findUnique({ where: { ventaId } });
    return row ? this.toDomain(row) : null;
  }

  async findAll(filtro?: FiltroBoletos): Promise<BoletoEntity[]> {
    const rows = await this.prisma.boleto.findMany({
      where: {
        eventoId: filtro?.eventoId,
        evento: filtro?.eventoCreadoPorId ? { creadoPorId: filtro.eventoCreadoPorId } : undefined,
        estado: filtro?.estado,
        ...(filtro?.busqueda
          ? {
              OR: [
                { folio: { contains: filtro.busqueda } },
                { venta: { nombreComprador: { contains: filtro.busqueda } } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.toDomain(row));
  }

  async create(data: CrearBoletoData): Promise<BoletoEntity> {
    const row = await this.prisma.boleto.create({
      data: {
        folio: data.folio,
        ventaId: data.ventaId,
        eventoId: data.eventoId,
        tokenValidacionHash: data.tokenValidacionHash,
        personasCompradas: data.personasCompradas,
        personasIngresadas: 0,
        estado: EstadoBoleto.PENDIENTE,
      },
    });
    return this.toDomain(row);
  }

  async asignarPdfUrl(boletoId: string, pdfUrl: string, tokenValidacionHash: string): Promise<boolean> {
    // El hash va en el mismo UPDATE: si otra regeneracion roto el token mientras se subia este
    // PDF, no se sobrescribe pdfUrl con un PDF cuyo QR ya no vale.
    const resultado = await this.prisma.boleto.updateMany({
      where: { id: boletoId, tokenValidacionHash },
      data: { pdfUrl },
    });
    return resultado.count === 1;
  }

  async rotarToken(boletoId: string, nuevoTokenValidacionHash: string): Promise<boolean> {
    // El filtro por estado va en el mismo UPDATE: una cancelacion simultanea no puede
    // colarse entre la comprobacion y la rotacion.
    const resultado = await this.prisma.boleto.updateMany({
      where: { id: boletoId, estado: { notIn: [...ESTADOS_TERMINALES] } },
      data: { tokenValidacionHash: nuevoTokenValidacionHash, pdfUrl: null },
    });
    return resultado.count === 1;
  }

  async cambiarEstadoAtomico(
    boletoId: string,
    estadoEsperado: EstadoBoleto,
    personasIngresadasEsperadas: number,
    nuevoEstado: EstadoBoleto,
  ): Promise<boolean> {
    const resultado = await this.prisma.boleto.updateMany({
      where: { id: boletoId, estado: estadoEsperado, personasIngresadas: personasIngresadasEsperadas },
      data: { estado: nuevoEstado },
    });
    return resultado.count === 1;
  }

  async actualizarIngresoAtomico(
    boletoId: string,
    personasIngresadasEsperadas: number,
    nuevasPersonasIngresadas: number,
    nuevoEstado: EstadoBoleto,
    salida?: { maxSalidas: number | null },
  ): Promise<boolean> {
    const resultado = await this.prisma.boleto.updateMany({
      // Filtrar tambien por estado: sin esto, un escaneo que leyo el boleto antes de que lo
      // cancelaran aplicaba igual su CAS y lo dejaba en Utilizado, deshaciendo la cancelacion.
      where: {
        id: boletoId,
        personasIngresadas: personasIngresadasEsperadas,
        estado: { notIn: [...ESTADOS_TERMINALES] },
        // El limite va en el where: personasIngresadas puede volver al valor leido (salida y
        // reingreso intermedios) y, sin esta condicion, una salida rezagada lo excederia.
        ...(salida && salida.maxSalidas !== null ? { salidasRegistradas: { lt: salida.maxSalidas } } : {}),
      },
      data: {
        personasIngresadas: nuevasPersonasIngresadas,
        estado: nuevoEstado,
        ...(salida ? { salidasRegistradas: { increment: 1 } } : {}),
      },
    });
    return resultado.count === 1;
  }

  private toDomain(row: BoletoRow): BoletoEntity {
    return new BoletoEntity(
      row.id,
      row.folio,
      row.ventaId,
      row.eventoId,
      row.tokenValidacionHash,
      row.personasCompradas,
      row.personasIngresadas,
      row.estado as EstadoBoleto,
      row.pdfUrl,
      row.createdAt,
      row.updatedAt,
      row.salidasRegistradas,
    );
  }
}

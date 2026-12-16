import { Injectable } from '@nestjs/common';
import { Boleto as BoletoRow, Prisma, Venta as VentaRow } from '@prisma/client';
import { CrearVentaData, FiltroVentas, VentaRepositoryPort } from '@application/ports/repositories.port';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { VentaEntity } from '@domain/entities/venta.entity';
import { EstadoBoleto } from '@domain/enums/estado-boleto.enum';
import { Folio } from '@domain/value-objects/folio.vo';
import { anioEnZonaMx } from '@shared/zona-horaria.util';
import { dineroADecimal, dineroDesdeDecimal, dineroDesdeDecimalONull } from '../dinero.mapper';
import { PrismaService } from '../prisma.service';

const PREFIJO_FOLIO = 'RV';
// Reintentos si el folio choca con uno emitido por fuera del contador (ver resincronizarContador).
const MAX_INTENTOS_FOLIO = 3;

@Injectable()
export class VentaPrismaRepository implements VentaRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string): Promise<VentaEntity | null> {
    const row = await this.prisma.venta.findUnique({ where: { id } });
    return row ? this.toDomain(row) : null;
  }

  async findAll(filtro?: FiltroVentas): Promise<VentaEntity[]> {
    const rows = await this.prisma.venta.findMany({
      where: {
        eventoId: filtro?.eventoId,
        evento: filtro?.eventoCreadoPorId ? { creadoPorId: filtro.eventoCreadoPorId } : undefined,
        fechaCompra: {
          gte: filtro?.desde,
          lte: filtro?.hasta,
        },
      },
      orderBy: { fechaCompra: 'desc' },
    });
    return rows.map((row) => this.toDomain(row));
  }

  async registrarConBoleto(
    data: CrearVentaData,
    tokenValidacionHash: string,
  ): Promise<{ venta: VentaEntity; boleto: BoletoEntity }> {
    for (let intento = 1; ; intento++) {
      // Fuera del callback para poder resincronizar ese anio si el folio choca.
      const contexto: { anio?: number } = {};
      try {
        return await this.prisma.$transaction(async (tx) => {
          const venta = await tx.venta.create({
            data: {
              eventoId: data.eventoId,
              nombreComprador: data.nombreComprador,
              email: data.email,
              cantidadPersonas: data.cantidadPersonas,
              montoTotal: dineroADecimal(data.montoTotal),
              precioUnitarioAplicado:
                data.precioUnitarioAplicado === null ? null : dineroADecimal(data.precioUnitarioAplicado),
              esCortesia: data.esCortesia,
              motivoCortesia: data.motivoCortesia,
              registradoPorId: data.registradoPorId,
            },
          });

          // El folio (RV<anio>-NNN) es unico globalmente, no por evento, y el anio va en
          // hora de Ciudad de Mexico (ver anioEnZonaMx). El upsert bloquea la fila del anio
          // hasta el commit, asi que dos ventas simultaneas reciben numeros distintos; si la
          // transaccion se deshace, el incremento tambien.
          const anio = anioEnZonaMx(venta.fechaCompra);
          contexto.anio = anio;
          const [{ ultimo }] = await tx.$queryRaw<{ ultimo: number }[]>`
            INSERT INTO "FolioContador" ("anio", "ultimo") VALUES (${anio}::INTEGER, 1)
            ON CONFLICT ("anio") DO UPDATE SET "ultimo" = "FolioContador"."ultimo" + 1
            RETURNING "ultimo"`;

          const boleto = await tx.boleto.create({
            data: {
              folio: Folio.generar(PREFIJO_FOLIO, anio, ultimo).toString(),
              ventaId: venta.id,
              eventoId: venta.eventoId,
              tokenValidacionHash,
              personasCompradas: venta.cantidadPersonas,
              personasIngresadas: 0,
              estado: EstadoBoleto.PENDIENTE,
            },
          });

          return { venta: this.toDomain(venta), boleto: this.boletoToDomain(boleto) };
        });
      } catch (error) {
        if (contexto.anio === undefined || intento >= MAX_INTENTOS_FOLIO || !this.esFolioDuplicado(error)) {
          throw error;
        }
        await this.resincronizarContador(contexto.anio);
      }
    }
  }

  private esFolioDuplicado(error: unknown): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002' &&
      String(error.meta?.target).includes('folio')
    );
  }

  // El contador solo se queda atras si alguien emitio folios sin pasar por el: el codigo
  // anterior (que numeraba contando ventas) sigue atendiendo durante la conmutacion
  // azul/verde o tras una reversion. Como el choque deshace tambien el incremento, sin esto
  // todas las ventas siguientes chocarian con el mismo folio. Lo sube al mayor folio emitido.
  private async resincronizarContador(anio: number): Promise<void> {
    const patronFolio = `${PREFIJO_FOLIO}${anio}-%`;
    await this.prisma.$executeRaw`
      INSERT INTO "FolioContador" ("anio", "ultimo")
      SELECT ${anio}::INTEGER, COALESCE(MAX(substring("folio" from '-([0-9]{1,9})$')::INTEGER), 0)
      FROM "Boleto" WHERE "folio" LIKE ${patronFolio}
      ON CONFLICT ("anio") DO UPDATE SET "ultimo" = GREATEST("FolioContador"."ultimo", EXCLUDED."ultimo")`;
  }

  private toDomain(row: VentaRow): VentaEntity {
    return new VentaEntity(
      row.id,
      row.eventoId,
      row.nombreComprador,
      row.email,
      row.cantidadPersonas,
      dineroDesdeDecimalONull(row.montoTotal),
      row.registradoPorId,
      row.fechaCompra,
      dineroDesdeDecimalONull(row.precioUnitarioAplicado),
      dineroDesdeDecimal(row.descuentoAplicado),
      row.esCortesia,
      row.motivoCortesia,
    );
  }

  private boletoToDomain(row: BoletoRow): BoletoEntity {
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

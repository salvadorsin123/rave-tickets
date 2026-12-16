import { Prisma } from '@prisma/client';
import { DashboardPrismaRepository } from './dashboard.prisma.repository';
import { PrismaService } from '../prisma.service';
import { EscaneoRepositoryPort } from '@application/ports/repositories.port';

// P-04: los ingresos se suman en centavos. En float, 0.10 + 0.20 = 0.30000000000000004.
describe('DashboardPrismaRepository (ingresos sin error de coma flotante)', () => {
  function crearRepositorio(montos: (string | null)[]) {
    const ventas = montos.map((monto, i) => ({
      fechaCompra: new Date('2026-06-01T12:00:00Z'),
      montoTotal: monto === null ? null : new Prisma.Decimal(monto),
      eventoId: i % 2 === 0 ? 'evento-a' : 'evento-b',
    }));
    const prisma = {
      venta: { findMany: jest.fn().mockResolvedValue(ventas) },
      boleto: { findMany: jest.fn().mockResolvedValue([]) },
      evento: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'evento-a', nombre: 'A' },
          { id: 'evento-b', nombre: 'B' },
          { id: 'evento-c', nombre: 'C' },
        ]),
      },
      usuario: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;
    const escaneos = { topEscaneadores: jest.fn().mockResolvedValue([]) } as unknown as EscaneoRepositoryPort;
    return new DashboardPrismaRepository(prisma, escaneos);
  }

  it('ingresosTotales: 0.10 + 0.20 = 0.30 exacto', async () => {
    const estadisticas = await crearRepositorio(['0.10', '0.20']).obtenerEstadisticas({
      esSuperAdmin: false,
    });

    expect(estadisticas.ingresosTotales).toBe(0.3);
  });

  it('muchas ventas de 0.10 suman exacto, total y por evento; las de monto null no cuentan', async () => {
    const montos = [...Array.from({ length: 1000 }, () => '0.10'), null, null];

    const estadisticas = await crearRepositorio(montos).obtenerEstadisticas({ esSuperAdmin: false });

    expect(estadisticas.ingresosTotales).toBe(100);
    expect(estadisticas.ingresosPorEvento).toEqual([
      { eventoId: 'evento-a', nombreEvento: 'A', total: 50 },
      { eventoId: 'evento-b', nombreEvento: 'B', total: 50 },
    ]);
  });

  it('ordena los eventos por ingreso, de mayor a menor, y omite los que no tienen', async () => {
    // evento-a: 19.99 + 0.01; evento-b: 30.00
    const estadisticas = await crearRepositorio(['19.99', '30.00', '0.01']).obtenerEstadisticas({
      esSuperAdmin: false,
    });

    expect(estadisticas.ingresosPorEvento.map((e) => [e.eventoId, e.total])).toEqual([
      ['evento-b', 30],
      ['evento-a', 20],
    ]);
  });
});

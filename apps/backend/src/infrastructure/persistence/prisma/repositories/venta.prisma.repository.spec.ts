import { Prisma } from '@prisma/client';
import { VentaPrismaRepository } from './venta.prisma.repository';
import { PrismaService } from '../prisma.service';
import { Dinero } from '@domain/value-objects/dinero.vo';

const datosVenta = {
  eventoId: 'evento-1',
  nombreComprador: 'Juan Perez',
  email: null,
  cantidadPersonas: 2,
  montoTotal: Dinero.desdeDecimal(500),
  precioUnitarioAplicado: Dinero.desdeDecimal(250),
  esCortesia: false,
  motivoCortesia: null,
  registradoPorId: 'admin-1',
};

function filaVenta(fechaCompra: Date) {
  return {
    id: 'venta-1',
    ...datosVenta,
    montoTotal: new Prisma.Decimal(500),
    precioUnitarioAplicado: new Prisma.Decimal(250),
    descuentoAplicado: new Prisma.Decimal(0),
    fechaCompra,
  };
}

function filaBoleto(folio: string) {
  return {
    id: 'boleto-1',
    folio,
    ventaId: 'venta-1',
    eventoId: 'evento-1',
    tokenValidacionHash: 'hash',
    personasCompradas: 2,
    personasIngresadas: 0,
    estado: 'Pendiente',
    pdfUrl: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

function folioDuplicado(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed on the fields: (`folio`)', {
    code: 'P2002',
    clientVersion: 'test',
    meta: { target: ['folio'] },
  });
}

describe('VentaPrismaRepository.registrarConBoleto (folio atomico)', () => {
  let tx: {
    venta: { create: jest.Mock };
    boleto: { create: jest.Mock };
    $queryRaw: jest.Mock;
  };
  let $transaction: jest.Mock;
  let $executeRaw: jest.Mock;
  let repository: VentaPrismaRepository;

  beforeEach(() => {
    tx = {
      venta: { create: jest.fn().mockResolvedValue(filaVenta(new Date('2026-06-01T12:00:00.000Z'))) },
      boleto: { create: jest.fn().mockImplementation(({ data }) => Promise.resolve(filaBoleto(data.folio))) },
      $queryRaw: jest.fn().mockResolvedValue([{ ultimo: 7 }]),
    };
    $transaction = jest.fn((callback: (cliente: typeof tx) => Promise<unknown>) => callback(tx));
    $executeRaw = jest.fn().mockResolvedValue(1);
    // Sin venta/boleto en el cliente raiz: cualquier escritura fuera de la transaccion revienta.
    repository = new VentaPrismaRepository({ $transaction, $executeRaw } as unknown as PrismaService);
  });

  it('crea venta, folio y boleto dentro de la misma transaccion', async () => {
    const { venta, boleto } = await repository.registrarConBoleto(datosVenta, 'hash');

    expect($transaction).toHaveBeenCalledTimes(1);
    expect(tx.venta.create).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.boleto.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        folio: 'RV2026-007',
        ventaId: 'venta-1',
        tokenValidacionHash: 'hash',
        personasCompradas: 2,
      }),
    });
    expect(venta.id).toBe('venta-1');
    expect(boleto.folio).toBe('RV2026-007');
  });

  it('guarda el snapshot financiero de la venta dentro de la transaccion', async () => {
    const { venta } = await repository.registrarConBoleto(datosVenta, 'hash');

    expect(tx.venta.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        montoTotal: new Prisma.Decimal('500.00'),
        precioUnitarioAplicado: new Prisma.Decimal('250.00'),
        esCortesia: false,
        motivoCortesia: null,
      }),
    });
    expect(venta).toMatchObject({
      montoTotal: Dinero.desdeDecimal(500),
      precioUnitarioAplicado: Dinero.desdeDecimal(250),
      descuentoAplicado: Dinero.cero(),
      esCortesia: false,
      motivoCortesia: null,
    });
  });

  it('toma el numero del upsert atomico del contador, con el anio como parametro', async () => {
    await repository.registrarConBoleto(datosVenta, 'hash');

    const [fragmentos, ...valores] = tx.$queryRaw.mock.calls[0];
    const sql = (fragmentos as string[]).join('?');
    expect(sql).toContain('INSERT INTO "FolioContador"');
    expect(sql).toContain('ON CONFLICT ("anio") DO UPDATE SET "ultimo" = "FolioContador"."ultimo" + 1');
    expect(sql).toContain('RETURNING "ultimo"');
    expect(valores).toEqual([2026]);
  });

  it('usa el anio en hora de Ciudad de Mexico', async () => {
    // 1 de enero 03:00 UTC sigue siendo 31 de diciembre en CDMX.
    tx.venta.create.mockResolvedValue(filaVenta(new Date('2027-01-01T03:00:00.000Z')));

    const { boleto } = await repository.registrarConBoleto(datosVenta, 'hash');

    expect(tx.$queryRaw.mock.calls[0].slice(1)).toEqual([2026]);
    expect(boleto.folio).toBe('RV2026-007');
  });

  it('si el boleto falla, el error sale de la transaccion (no queda venta suelta)', async () => {
    tx.boleto.create.mockRejectedValue(new Error('fallo al crear el boleto'));

    await expect(repository.registrarConBoleto(datosVenta, 'hash')).rejects.toThrow(
      'fallo al crear el boleto',
    );
    expect($transaction).toHaveBeenCalledTimes(1);
    expect($executeRaw).not.toHaveBeenCalled();
  });

  it('si el folio choca con uno emitido fuera del contador, lo resincroniza y reintenta', async () => {
    tx.boleto.create.mockRejectedValueOnce(folioDuplicado());
    tx.$queryRaw.mockResolvedValueOnce([{ ultimo: 7 }]).mockResolvedValueOnce([{ ultimo: 9 }]);

    const { boleto } = await repository.registrarConBoleto(datosVenta, 'hash');

    expect($transaction).toHaveBeenCalledTimes(2);
    expect($executeRaw).toHaveBeenCalledTimes(1);
    const [fragmentos, ...valores] = $executeRaw.mock.calls[0];
    expect((fragmentos as string[]).join('?')).toContain(
      'GREATEST("FolioContador"."ultimo", EXCLUDED."ultimo")',
    );
    expect(valores).toEqual([2026, 'RV2026-%']);
    expect(boleto.folio).toBe('RV2026-009');
  });

  it('deja de reintentar tras varios choques de folio', async () => {
    tx.boleto.create.mockRejectedValue(folioDuplicado());

    await expect(repository.registrarConBoleto(datosVenta, 'hash')).rejects.toBeInstanceOf(
      Prisma.PrismaClientKnownRequestError,
    );
    expect($transaction).toHaveBeenCalledTimes(3);
  });
});

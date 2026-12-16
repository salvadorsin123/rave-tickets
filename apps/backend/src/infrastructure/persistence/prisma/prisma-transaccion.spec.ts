import { PrismaTransaccion, clienteActual } from './prisma-transaccion';
import { PrismaService } from './prisma.service';

describe('PrismaTransaccion (P-03)', () => {
  const tx = { soy: 'tx' };
  let $transaction: jest.Mock;
  let prisma: PrismaService;
  let transaccion: PrismaTransaccion;

  beforeEach(() => {
    $transaction = jest.fn(async (fn: (cliente: unknown) => Promise<unknown>) => fn(tx));
    prisma = { $transaction } as unknown as PrismaService;
    transaccion = new PrismaTransaccion(prisma);
  });

  it('dentro de ejecutar los repositorios escriben con el cliente de la transaccion; fuera, con el normal', async () => {
    expect(clienteActual(prisma)).toBe(prisma);

    const dentro = await transaccion.ejecutar(async () => {
      await Promise.resolve(); // el contexto sobrevive a los await
      return clienteActual(prisma);
    });

    expect(dentro).toBe(tx);
    expect($transaction).toHaveBeenCalledTimes(1);
    expect(clienteActual(prisma)).toBe(prisma);
  });

  it('una llamada anidada se une a la transaccion abierta, sin abrir otra', async () => {
    const anidado = await transaccion.ejecutar(() => transaccion.ejecutar(async () => clienteActual(prisma)));

    expect(anidado).toBe(tx);
    expect($transaction).toHaveBeenCalledTimes(1);
  });

  it('si fn lanza, el error llega a $transaction (que hace ROLLBACK) y al llamador', async () => {
    const fallo = new Error('insert fallido');

    await expect(transaccion.ejecutar(() => Promise.reject(fallo))).rejects.toBe(fallo);
    await expect($transaction.mock.results[0].value).rejects.toBe(fallo);
  });
});

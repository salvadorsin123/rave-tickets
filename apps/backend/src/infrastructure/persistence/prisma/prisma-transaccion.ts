import { AsyncLocalStorage } from 'async_hooks';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TransaccionPort } from '@application/ports/transaccion.port';
import { PrismaService } from './prisma.service';

// Cliente de la transaccion abierta en el flujo asincrono actual (si la hay). Asi los
// repositorios no reciben el cliente por parametro ni cambian de firma.
const transaccionActual = new AsyncLocalStorage<Prisma.TransactionClient>();

/**
 * Cliente con el que debe escribir un repositorio: el de la transaccion en curso o, fuera de
 * una, el PrismaService normal. Los repositorios que participan en transacciones lo usan
 * con un helper `db()`.
 */
export function clienteActual(prisma: PrismaService): Prisma.TransactionClient {
  return transaccionActual.getStore() ?? prisma;
}

@Injectable()
export class PrismaTransaccion implements TransaccionPort {
  constructor(private readonly prisma: PrismaService) {}

  ejecutar<T>(fn: () => Promise<T>): Promise<T> {
    if (transaccionActual.getStore()) {
      return fn();
    }
    // Transaccion interactiva: si fn lanza, Prisma hace ROLLBACK de todo lo escrito con tx.
    return this.prisma.$transaction((tx) => transaccionActual.run(tx, fn));
  }
}

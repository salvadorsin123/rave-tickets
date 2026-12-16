import { Prisma } from '@prisma/client';
import { Dinero } from '@domain/value-objects/dinero.vo';

/**
 * Unico punto de conversion entre las columnas Decimal(10,2) y el VO Dinero (centavos). Pasa
 * por el texto del Decimal ("19.99"), sin convertirlo antes a number.
 */
export function dineroDesdeDecimal(valor: Prisma.Decimal): Dinero {
  return Dinero.desdeDecimal(valor.toFixed(2));
}

export function dineroDesdeDecimalONull(valor: Prisma.Decimal | null): Dinero | null {
  return valor === null ? null : dineroDesdeDecimal(valor);
}

export function dineroADecimal(dinero: Dinero): Prisma.Decimal {
  return new Prisma.Decimal(dinero.aDecimal());
}

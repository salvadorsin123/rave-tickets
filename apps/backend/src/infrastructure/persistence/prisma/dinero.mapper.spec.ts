import { Prisma } from '@prisma/client';
import { dineroADecimal, dineroDesdeDecimal, dineroDesdeDecimalONull } from './dinero.mapper';
import { Dinero } from '@domain/value-objects/dinero.vo';

describe('dinero.mapper (Decimal <-> Dinero)', () => {
  it('lee el Decimal de la columna sin pasar por float', () => {
    expect(dineroDesdeDecimal(new Prisma.Decimal('59.97')).centavos).toBe(5997);
    expect(dineroDesdeDecimal(new Prisma.Decimal('99999999.99')).centavos).toBe(9999999999);
    expect(dineroDesdeDecimal(new Prisma.Decimal(0)).esCero()).toBe(true);
  });

  it('null sigue siendo null', () => {
    expect(dineroDesdeDecimalONull(null)).toBeNull();
  });

  it('escribe un Decimal con dos decimales, ida y vuelta sin perdida', () => {
    const decimal = dineroADecimal(Dinero.desdeDecimal(19.99).multiplicar(3));

    expect(decimal.toFixed(2)).toBe('59.97');
    expect(dineroDesdeDecimal(decimal).centavos).toBe(5997);
  });
});

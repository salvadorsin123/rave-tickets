import { Dinero } from './dinero.vo';

describe('Dinero (P-04)', () => {
  it('multiplica en centavos enteros: 19.99 x 3 = 59.97 exacto (en float da 59.970000000000006)', () => {
    const total = Dinero.desdeDecimal(19.99).multiplicar(3);

    expect(total.centavos).toBe(5997);
    expect(total.aDecimal()).toBe('59.97');
    expect(total.aNumero()).toBe(59.97);
  });

  it('suma sin acumular error: 0.10 + 0.20 = 0.30', () => {
    expect(Dinero.desdeDecimal(0.1).sumar(Dinero.desdeDecimal(0.2)).aNumero()).toBe(0.3);
  });

  it('lee el texto de un Decimal y un number igual', () => {
    expect(Dinero.desdeDecimal('19.99').igualA(Dinero.desdeDecimal(19.99))).toBe(true);
    expect(Dinero.desdeDecimal('500.00').centavos).toBe(50000);
    expect(Dinero.desdeDecimal(99999999.99).centavos).toBe(9999999999);
  });

  it('redondea a centavos con la mitad lejos del cero', () => {
    expect(Dinero.desdeDecimal(1.005).centavos).toBe(101); // 1.005 * 100 = 100.49999999999999 en float
    expect(Dinero.desdeDecimal(0.004).centavos).toBe(0);
    expect(Dinero.desdeDecimal(-1.005).centavos).toBe(-101);
  });

  it('porcentajeBps redondea la mitad lejos del cero, con enteros', () => {
    expect(Dinero.desdeCentavos(1000).porcentajeBps(250).centavos).toBe(25); // 2.5 % de 10.00
    expect(Dinero.desdeCentavos(1999).porcentajeBps(500).centavos).toBe(100); // 99.95 -> 100
    expect(Dinero.desdeCentavos(1).porcentajeBps(5000).centavos).toBe(1); // 0.5 -> 1
    expect(Dinero.desdeCentavos(1).porcentajeBps(4999).centavos).toBe(0); // 0.4999 -> 0
    expect(Dinero.desdeCentavos(-1).porcentajeBps(5000).centavos).toBe(-1);
    expect(Dinero.desdeCentavos(9999999999).porcentajeBps(10000).centavos).toBe(9999999999);
  });

  it('compara importes', () => {
    const diez = Dinero.desdeDecimal(10);
    const cinco = Dinero.desdeDecimal(5);

    expect(diez.mayorQue(cinco)).toBe(true);
    expect(cinco.mayorQue(diez)).toBe(false);
    expect(diez.compararCon(cinco)).toBeGreaterThan(0);
    expect(cinco.compararCon(diez)).toBeLessThan(0);
    expect(Dinero.cero().esCero()).toBe(true);
    expect(diez.igualA(Dinero.desdeCentavos(1000))).toBe(true);
  });

  it('formatea dos decimales tambien en montos chicos y negativos', () => {
    expect(Dinero.desdeCentavos(5).aDecimal()).toBe('0.05');
    expect(Dinero.desdeCentavos(-150).aDecimal()).toBe('-1.50');
    expect(Dinero.cero().aDecimal()).toBe('0.00');
  });

  it('rechaza factores y puntos basicos no enteros, y montos no finitos', () => {
    expect(() => Dinero.desdeDecimal(10).multiplicar(1.5)).toThrow(RangeError);
    expect(() => Dinero.desdeDecimal(10).porcentajeBps(2.5)).toThrow(RangeError);
    expect(() => Dinero.desdeDecimal(Number.NaN)).toThrow(RangeError);
    expect(() => Dinero.desdeDecimal('abc')).toThrow(RangeError);
    expect(() => Dinero.desdeCentavos(1.5)).toThrow(RangeError);
  });

  it('se serializa a JSON como numero en pesos (mismo contrato que antes)', () => {
    const cuerpo = JSON.parse(JSON.stringify({ montoTotal: Dinero.desdeDecimal(19.99).multiplicar(3) }));

    expect(cuerpo).toEqual({ montoTotal: 59.97 });
  });
});

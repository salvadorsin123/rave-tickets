/**
 * Importe en pesos guardado como centavos enteros: sumar o multiplicar centavos nunca arrastra
 * errores de coma flotante (en float, 19.99 * 3 = 59.970000000000006). Todo calculo de dinero
 * del dominio pasa por aqui; los `number` con decimales solo aparecen en los bordes (DTO de
 * entrada y JSON de salida, via toJSON).
 * Redondeo: siempre a centavos, la mitad se aleja del cero (0.005 -> 0.01, -0.005 -> -0.01).
 */
export class Dinero {
  private constructor(public readonly centavos: number) {}

  static cero(): Dinero {
    return new Dinero(0);
  }

  static desdeCentavos(centavos: number): Dinero {
    if (!Number.isSafeInteger(centavos)) {
      throw new RangeError(`Centavos invalidos: ${centavos}`);
    }
    return new Dinero(centavos);
  }

  /**
   * Desde un importe en pesos: un number (DTO, columnas ya convertidas) o el texto de un
   * Decimal ("19.99"). Se redondea a centavos.
   */
  static desdeDecimal(valor: number | string): Dinero {
    const numero = typeof valor === 'string' ? Number(valor) : valor;
    if (!Number.isFinite(numero)) {
      throw new RangeError(`Importe invalido: ${valor}`);
    }
    // toPrecision(15) quita el ruido binario de la multiplicacion (1.005 * 100 =
    // 100.49999999999999 -> 100.5) antes de redondear la mitad.
    const centavos = Number((numero * 100).toPrecision(15));
    return Dinero.desdeCentavos(redondearMitadLejosDeCero(centavos));
  }

  /** Texto con dos decimales, para columnas Decimal(10,2): "59.97". */
  aDecimal(): string {
    const signo = this.centavos < 0 ? '-' : '';
    const absoluto = Math.abs(this.centavos);
    const pesos = Math.trunc(absoluto / 100);
    const resto = (absoluto % 100).toString().padStart(2, '0');
    return `${signo}${pesos}.${resto}`;
  }

  /** Pesos como number (59.97). Solo para mostrar o serializar, no para seguir calculando. */
  aNumero(): number {
    return this.centavos / 100;
  }

  sumar(otro: Dinero): Dinero {
    return Dinero.desdeCentavos(this.centavos + otro.centavos);
  }

  /** Por un entero (personas, boletos): nunca por una fraccion. */
  multiplicar(factor: number): Dinero {
    if (!Number.isInteger(factor)) {
      throw new RangeError(`El factor debe ser entero: ${factor}`);
    }
    return Dinero.desdeCentavos(this.centavos * factor);
  }

  /**
   * Porcentaje en puntos basicos (1 bps = 0.01 %, 10000 = 100 %), redondeado a centavos con la
   * mitad lejos del cero. Se calcula con enteros: 1000 centavos al 2.5 % (250 bps) = 25 centavos.
   */
  porcentajeBps(bps: number): Dinero {
    if (!Number.isInteger(bps)) {
      throw new RangeError(`Los puntos basicos deben ser enteros: ${bps}`);
    }
    const producto = this.centavos * bps;
    const cociente = Math.trunc(producto / 10000);
    const resto = producto - cociente * 10000;
    const ajuste = Math.abs(resto) * 2 >= 10000 ? Math.sign(producto) : 0;
    return Dinero.desdeCentavos(cociente + ajuste);
  }

  esCero(): boolean {
    return this.centavos === 0;
  }

  igualA(otro: Dinero): boolean {
    return this.centavos === otro.centavos;
  }

  mayorQue(otro: Dinero): boolean {
    return this.centavos > otro.centavos;
  }

  /** Negativo, cero o positivo, para ordenar. */
  compararCon(otro: Dinero): number {
    return this.centavos - otro.centavos;
  }

  /**
   * Al serializar a JSON sale como numero en pesos (59.97), igual que antes de usar centavos:
   * las entidades que llevan Dinero se responden sin cambiar el contrato de la API.
   */
  toJSON(): number {
    return this.aNumero();
  }

  toString(): string {
    return this.aDecimal();
  }
}

function redondearMitadLejosDeCero(valor: number): number {
  return Math.sign(valor) * Math.round(Math.abs(valor));
}

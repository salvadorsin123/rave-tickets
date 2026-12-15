import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CrearEventoDto, EditarEventoDto } from './eventos.dto';

const UUID = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';
const BASE_CREAR = { nombre: 'Evento', fecha: '2027-01-15T22:00:00Z' };

/** Propiedades con error al validar el DTO como lo haria el ValidationPipe global. */
function erroresDe<T extends object>(clase: new () => T, cuerpo: object): string[] {
  return validateSync(plainToInstance(clase, cuerpo)).map((e) => e.property);
}

describe('eventos.dto: claves de logo y fondo', () => {
  describe.each([
    ['CrearEventoDto', CrearEventoDto, BASE_CREAR],
    ['EditarEventoDto', EditarEventoDto, {}],
  ] as const)('%s', (_nombre, clase, base) => {
    it('acepta las claves con el formato que genera la subida', () => {
      expect(
        erroresDe(clase, {
          ...base,
          logoUrl: `eventos-logos/${UUID}.png`,
          imagenFondoUrl: `eventos-fondos/${UUID}.jpg`,
        }),
      ).toEqual([]);
    });

    it('acepta omitirlas o mandarlas en null', () => {
      expect(erroresDe(clase, base)).toEqual([]);
      expect(erroresDe(clase, { ...base, logoUrl: null, imagenFondoUrl: null })).toEqual([]);
    });

    it.each([
      'boletos/RV2026-003.pdf',
      '../x/y.png',
      `eventos-logos/../boletos/${UUID}.png`,
      `eventos-fondos/${UUID}.png`,
      `eventos-logos/${UUID}.pdf`,
      `eventos-logos/${UUID}xpng`,
      `eventos-logos/${UUID}.png/extra`,
      `/eventos-logos/${UUID}.png`,
      `http://minio:9000/boletos-pdf/eventos-logos/${UUID}.png`,
      'eventos-logos/no-es-uuid.png',
      '',
    ])('rechaza logoUrl = %p', (clave) => {
      expect(erroresDe(clase, { ...base, logoUrl: clave })).toEqual(['logoUrl']);
    });

    it.each([
      'boletos/RV2026-003.pdf',
      `eventos-logos/${UUID}.jpg`,
      `eventos-fondos/${UUID}.gif`,
      `eventos-fondos/${UUID}.jpg\nboletos/x.pdf`,
    ])('rechaza imagenFondoUrl = %p', (clave) => {
      expect(erroresDe(clase, { ...base, imagenFondoUrl: clave })).toEqual(['imagenFondoUrl']);
    });
  });
});

describe('eventos.dto: control de reingreso (V-16)', () => {
  describe.each([
    ['CrearEventoDto', CrearEventoDto, BASE_CREAR],
    ['EditarEventoDto', EditarEventoDto, {}],
  ] as const)('%s', (_nombre, clase, base) => {
    it('acepta el interruptor y un limite entero, o el limite en null (sin limite)', () => {
      expect(erroresDe(clase, { ...base, permiteReingreso: false, maxReingresos: 0 })).toEqual([]);
      expect(erroresDe(clase, { ...base, permiteReingreso: true, maxReingresos: 3 })).toEqual([]);
      expect(erroresDe(clase, { ...base, maxReingresos: null })).toEqual([]);
    });

    it.each([-1, 1.5, 101, 'dos'])('rechaza maxReingresos = %p', (valor) => {
      expect(erroresDe(clase, { ...base, maxReingresos: valor })).toEqual(['maxReingresos']);
    });
  });
});

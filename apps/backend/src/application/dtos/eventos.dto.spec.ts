import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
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

// V-33: con @Type(() => Date), 0 y false llegaban como 1970-01-01 y true como 1970-01-01T00:00:00.001Z.
// Mismas opciones que el ValidationPipe global de main.ts (con conversion implicita).
describe('eventos.dto: fecha solo ISO 8601 (V-33)', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
  });

  describe.each([
    ['CrearEventoDto', CrearEventoDto, { nombre: 'Evento' }],
    ['EditarEventoDto', EditarEventoDto, {}],
  ] as const)('%s', (_nombre, clase, base) => {
    const validar = (fecha: unknown): Promise<{ fecha?: unknown }> =>
      pipe.transform({ ...base, fecha }, { type: 'body', metatype: clase }) as Promise<{ fecha?: unknown }>;

    it.each([
      0,
      false,
      true,
      'no-fecha',
      '',
      1768514400000,
      '2027-02-30T22:00:00Z',
      [],
      {},
      // ISO 8601 que new Date() no entiende (Invalid Date -> 500 con @IsISO8601).
      '2027-W01-1',
      '2027-015',
      '20270115',
      '20270115T220000Z',
      '2027-01-15T22,5',
      // Formatos que new Date() interpreta mal o segun la zona del servidor.
      '-2027-01-15',
      '+2027-01-15',
      '2027-01-15 22:00',
      '2027-01-15',
      '2027-01-15T22:00:00',
      '2027-13-01T00:00:00Z',
      '2027-01-15T25:00:00Z',
      // Fuera del rango de negocio: en UTC el primero cae en el anio 10000 (500 en Prisma).
      '9999-12-31T23:59:59-14:00',
      '2101-01-01T00:00:00Z',
      '1999-12-31T23:59:59Z',
    ])('rechaza fecha = %p con 400', async (fecha) => {
      await expect(validar(fecha)).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each(['2027-01-15T22:00:00Z', '2027-01-15T22:00:00.000Z', '2027-01-15T16:00:00-06:00'])(
      'acepta la fecha ISO %p tal cual',
      async (fecha) => {
        expect((await validar(fecha)).fecha).toBe(fecha);
      },
    );
  });
});

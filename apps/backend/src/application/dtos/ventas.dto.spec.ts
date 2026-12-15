import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { RegistrarVentaDto } from './ventas.dto';
import { CrearEventoDto, EditarEventoDto } from './eventos.dto';

// Mismas opciones que el ValidationPipe global de main.ts.
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
  transformOptions: { enableImplicitConversion: true },
});

function validarCuerpo<T>(metatype: new () => T, cuerpo: object): Promise<T> {
  return pipe.transform(cuerpo, { type: 'body', metatype }) as Promise<T>;
}

const VENTA = {
  eventoId: '0b6f0f8e-3c1a-4c55-9a43-3f7f2b9d6a10',
  nombreComprador: 'Juan Perez',
  cantidadPersonas: 5,
};

// V-10: el importe lo calcula el servidor; el cliente no puede mandarlo.
describe('RegistrarVentaDto (precio calculado en servidor)', () => {
  it('acepta una venta sin monto', async () => {
    await expect(validarCuerpo(RegistrarVentaDto, VENTA)).resolves.toBeInstanceOf(RegistrarVentaDto);
  });

  it('rechaza con 400 una venta que trae montoTotal', async () => {
    await expect(validarCuerpo(RegistrarVentaDto, { ...VENTA, montoTotal: 0.01 })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rechaza con 400 una cortesia sin motivo o con motivo en blanco', async () => {
    await expect(validarCuerpo(RegistrarVentaDto, { ...VENTA, esCortesia: true })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      validarCuerpo(RegistrarVentaDto, { ...VENTA, esCortesia: true, motivoCortesia: '    ' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('acota el motivo de la cortesia a 3-255 caracteres', async () => {
    await expect(
      validarCuerpo(RegistrarVentaDto, { ...VENTA, esCortesia: true, motivoCortesia: 'ab' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      validarCuerpo(RegistrarVentaDto, { ...VENTA, esCortesia: true, motivoCortesia: 'a'.repeat(256) }),
    ).rejects.toBeInstanceOf(BadRequestException);
    const dto = await validarCuerpo(RegistrarVentaDto, {
      ...VENTA,
      esCortesia: true,
      motivoCortesia: '  Prensa  ',
    });
    expect(dto.motivoCortesia).toBe('Prensa');
  });
});

// precioBase es Decimal(10,2): fuera de rango o con mas de 2 decimales daba 500 en Postgres.
describe.each([
  ['CrearEventoDto', CrearEventoDto, { nombre: 'Evento', fecha: '2027-01-15T22:00:00Z' }],
  ['EditarEventoDto', EditarEventoDto, {}],
] as const)('%s.precioBase', (_nombre, clase, base) => {
  it('acepta el maximo de Decimal(10,2)', async () => {
    await expect(validarCuerpo(clase, { ...base, precioBase: 99999999.99 })).resolves.toBeDefined();
  });

  it.each([100000000, 1e20, 10.005])('rechaza %p con 400', async (precioBase) => {
    await expect(validarCuerpo(clase, { ...base, precioBase })).rejects.toBeInstanceOf(BadRequestException);
  });

  // Con enableImplicitConversion, Number("") === Number(false) === 0: un precio vacio o
  // false dejaba el evento gratis. Se valida el valor crudo del JSON, como en V-27.
  it.each([0, 150, 99.5])('acepta el numero real %p', async (precioBase) => {
    const dto = await validarCuerpo(clase, { ...base, precioBase });
    expect(dto.precioBase).toBe(precioBase);
  });

  it('acepta null (sin precio)', async () => {
    const dto = await validarCuerpo(clase, { ...base, precioBase: null });
    expect(dto.precioBase).toBeNull();
  });

  it.each(['', '   ', false, true, '100', '0', [], {}])('rechaza %p con 400', async (precioBase) => {
    await expect(validarCuerpo(clase, { ...base, precioBase })).rejects.toBeInstanceOf(BadRequestException);
  });
});

// V-27: con enableImplicitConversion, Boolean("false") === true. Los booleanos deben validar
// el valor crudo del JSON: solo true/false reales.
const NO_BOOLEANOS = ['false', 'true', 1, 0, 'no'];

describe('RegistrarVentaDto.esCortesia (booleano estricto)', () => {
  const CORTESIA = { ...VENTA, motivoCortesia: 'Prensa' };

  it('acepta true real', async () => {
    const dto = await validarCuerpo(RegistrarVentaDto, { ...CORTESIA, esCortesia: true });
    expect(dto.esCortesia).toBe(true);
  });

  it('rechaza false real con 400 (solo admite true)', async () => {
    await expect(validarCuerpo(RegistrarVentaDto, { ...CORTESIA, esCortesia: false })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it.each(NO_BOOLEANOS)('rechaza %p con 400', async (esCortesia) => {
    await expect(validarCuerpo(RegistrarVentaDto, { ...CORTESIA, esCortesia })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe.each([
  ['CrearEventoDto', CrearEventoDto, { nombre: 'Evento', fecha: '2027-01-15T22:00:00Z' }],
  ['EditarEventoDto', EditarEventoDto, {}],
] as const)('%s.permiteReingreso (booleano estricto)', (_nombre, clase, base) => {
  it.each([true, false])('acepta %p real', async (permiteReingreso) => {
    const dto = await validarCuerpo(clase, { ...base, permiteReingreso });
    expect(dto.permiteReingreso).toBe(permiteReingreso);
  });

  it.each(NO_BOOLEANOS)('rechaza %p con 400', async (permiteReingreso) => {
    await expect(validarCuerpo(clase, { ...base, permiteReingreso })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

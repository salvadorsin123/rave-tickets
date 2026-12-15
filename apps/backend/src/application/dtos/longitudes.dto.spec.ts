import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { BloquearFraudeDto } from './boletos.dto';
import { CrearEventoDto, EditarEventoDto } from './eventos.dto';
import { CrearAdminDto, CrearEscaneadorDto, EditarUsuarioDto } from './usuarios.dto';
import { RegistrarVentaDto } from './ventas.dto';

// Sin estos limites, un string mas largo que su VarChar(n) o un entero fuera de rango
// llegaba hasta Postgres y el cliente recibia 500 en vez de 400 (V-18).
async function propiedadesInvalidas<T extends object>(clase: new () => T, datos: object): Promise<string[]> {
  const errores = await validate(plainToInstance(clase, datos));
  return errores.map((e) => e.property).sort();
}

// Los email no necesitan @MaxLength: @IsEmail ya rechaza mas de 254 caracteres (VarChar(255)).
const largo = (n: number): string => 'a'.repeat(n);

const EVENTO_VALIDO = { nombre: 'Evento', fecha: '2026-12-31T22:00:00Z' };
const VENTA_VALIDA = {
  eventoId: '0b6f0f8e-3c1a-4c55-9a43-3f7f2b9d6a10',
  nombreComprador: 'Juan Perez',
  cantidadPersonas: 2,
};

describe('Limites de longitud y rango de los DTOs', () => {
  it('CrearEventoDto rechaza una descripcion de mas de 1000 caracteres', async () => {
    expect(
      await propiedadesInvalidas(CrearEventoDto, { ...EVENTO_VALIDO, descripcion: largo(1000) }),
    ).toEqual([]);
    expect(
      await propiedadesInvalidas(CrearEventoDto, { ...EVENTO_VALIDO, descripcion: largo(1001) }),
    ).toEqual(['descripcion']);
  });

  it('CrearEventoDto rechaza nombre > 150, lugar > 255 y URLs > 500', async () => {
    expect(
      await propiedadesInvalidas(CrearEventoDto, {
        ...EVENTO_VALIDO,
        nombre: largo(151),
        lugar: largo(256),
        logoUrl: largo(501),
        imagenFondoUrl: largo(501),
      }),
    ).toEqual(['imagenFondoUrl', 'logoUrl', 'lugar', 'nombre']);
  });

  it('EditarEventoDto aplica los mismos limites', async () => {
    expect(
      await propiedadesInvalidas(EditarEventoDto, {
        nombre: largo(151),
        descripcion: largo(1001),
        lugar: largo(256),
        logoUrl: largo(501),
        imagenFondoUrl: largo(501),
      }),
    ).toEqual(['descripcion', 'imagenFondoUrl', 'logoUrl', 'lugar', 'nombre']);
  });

  it('RegistrarVentaDto rechaza nombreComprador > 150', async () => {
    expect(
      await propiedadesInvalidas(RegistrarVentaDto, { ...VENTA_VALIDA, nombreComprador: largo(150) }),
    ).toEqual([]);
    expect(
      await propiedadesInvalidas(RegistrarVentaDto, { ...VENTA_VALIDA, nombreComprador: largo(151) }),
    ).toEqual(['nombreComprador']);
  });

  it('RegistrarVentaDto rechaza cantidadPersonas por encima del maximo', async () => {
    expect(
      await propiedadesInvalidas(RegistrarVentaDto, { ...VENTA_VALIDA, cantidadPersonas: 1000 }),
    ).toEqual([]);
    expect(
      await propiedadesInvalidas(RegistrarVentaDto, { ...VENTA_VALIDA, cantidadPersonas: 1001 }),
    ).toEqual(['cantidadPersonas']);
    expect(
      await propiedadesInvalidas(RegistrarVentaDto, { ...VENTA_VALIDA, cantidadPersonas: 2147483648 }),
    ).toEqual(['cantidadPersonas']);
  });

  it('los DTOs de usuarios rechazan un nombre de mas de 150 caracteres', async () => {
    const datos = { nombre: largo(151), email: 'ana@rave.local', password: 'contrasena-segura' };
    expect(await propiedadesInvalidas(CrearEscaneadorDto, datos)).toEqual(['nombre']);
    expect(await propiedadesInvalidas(CrearAdminDto, datos)).toEqual(['nombre']);
    expect(await propiedadesInvalidas(EditarUsuarioDto, { nombre: largo(151) })).toEqual(['nombre']);
  });

  it('BloquearFraudeDto rechaza un motivo de mas de 1000 caracteres', async () => {
    expect(await propiedadesInvalidas(BloquearFraudeDto, { motivo: largo(1000) })).toEqual([]);
    expect(await propiedadesInvalidas(BloquearFraudeDto, { motivo: largo(1001) })).toEqual(['motivo']);
  });
});

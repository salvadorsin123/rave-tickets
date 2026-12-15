import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { EditarEventoDto } from './eventos.dto';
import { EditarUsuarioDto } from './usuarios.dto';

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

// @IsOptional deja pasar null; en un PATCH, null en una columna NOT NULL llegaba hasta Prisma
// y respondia 500. Omitir el campo sigue siendo valido; null solo donde la columna lo admite.
describe('EditarEventoDto: null en el PATCH', () => {
  it.each(['nombre', 'fecha'])('rechaza %s: null con 400 (columna NOT NULL)', async (campo) => {
    await expect(validarCuerpo(EditarEventoDto, { [campo]: null })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it.each(['descripcion', 'lugar', 'logoUrl', 'imagenFondoUrl', 'precioBase', 'maxReingresos'])(
    'acepta %s: null (columna opcional)',
    async (campo) => {
      expect(await validarCuerpo(EditarEventoDto, { [campo]: null })).toHaveProperty(campo, null);
    },
  );

  it('acepta omitir todos los campos o mandar valores reales', async () => {
    await expect(validarCuerpo(EditarEventoDto, {})).resolves.toBeInstanceOf(EditarEventoDto);
    const dto = await validarCuerpo(EditarEventoDto, { nombre: 'Evento', fecha: '2027-01-15T22:00:00Z' });
    expect(dto.nombre).toBe('Evento');
    expect(dto.fecha).toEqual(new Date('2027-01-15T22:00:00Z'));
  });
});

describe('EditarUsuarioDto: null en el PATCH', () => {
  it.each(['nombre', 'email'])('rechaza %s: null con 400 (columna NOT NULL)', async (campo) => {
    await expect(validarCuerpo(EditarUsuarioDto, { [campo]: null })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('acepta omitir los campos o mandar valores reales', async () => {
    await expect(validarCuerpo(EditarUsuarioDto, {})).resolves.toBeInstanceOf(EditarUsuarioDto);
    const dto = await validarCuerpo(EditarUsuarioDto, { nombre: 'Ana', email: 'ana@rave.local' });
    expect(dto).toMatchObject({ nombre: 'Ana', email: 'ana@rave.local' });
  });
});

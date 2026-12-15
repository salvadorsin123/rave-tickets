import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CambiarRolDto } from './usuarios.dto';
import { RolNombre } from '@domain/enums/rol.enum';

const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });

const validar = (rol: unknown): Promise<unknown> =>
  pipe.transform({ rol }, { type: 'body', metatype: CambiarRolDto });

// S0: el rol creador existe, pero no se asigna con cambiar-rol (llega con la aprobacion, S1).
describe('CambiarRolDto', () => {
  it.each([RolNombre.SUPER_ADMIN, RolNombre.ADMIN, RolNombre.ESCANEADOR])('acepta %s', async (rol) => {
    await expect(validar(rol)).resolves.toMatchObject({ rol });
  });

  it.each([RolNombre.CREADOR, 'comprador', ''])('rechaza "%s" con 400', async (rol) => {
    await expect(validar(rol)).rejects.toBeInstanceOf(BadRequestException);
  });
});

import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { BoletosController } from './boletos.controller';
import { RolesGuard } from '@presentation/guards/roles.guard';
import { RolNombre } from '@domain/enums/rol.enum';

// Reflector y RolesGuard reales sobre la metadata del controlador (como en
// administradores.controller.spec.ts): si alguien abre una accion al creador, este test lo detecta.
type Handler = keyof BoletosController;

function puede(handler: Handler, rol: RolNombre): boolean {
  const contexto = {
    switchToHttp: () => ({ getRequest: () => ({ user: { rol } }) }),
    getHandler: () => BoletosController.prototype[handler],
    getClass: () => BoletosController,
  } as unknown as ExecutionContext;
  return new RolesGuard(new Reflector()).canActivate(contexto);
}

describe('BoletosController (roles)', () => {
  // Regenerar rota el token: invalidaria el QR que ya tiene el comprador.
  const soloAdmin: Handler[] = ['regenerarPdf', 'cancelar', 'reembolsar', 'bloquearFraude'];

  it.each(soloAdmin)('%s es solo de admin: un creador recibe 403', (handler) => {
    expect(puede(handler, RolNombre.CREADOR)).toBe(false);
    expect(puede(handler, RolNombre.ADMIN)).toBe(true);
  });

  it.each(['listar', 'descargarPdf'] as Handler[])(
    '%s lo pueden usar admin y creador (la propiedad la revisa el caso de uso)',
    (handler) => {
      expect(puede(handler, RolNombre.CREADOR)).toBe(true);
      expect(puede(handler, RolNombre.ADMIN)).toBe(true);
      expect(puede(handler, RolNombre.ESCANEADOR)).toBe(false);
    },
  );
});

import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AdministradoresController } from './administradores.controller';
import { RolesGuard } from '@presentation/guards/roles.guard';
import { RolNombre } from '@domain/enums/rol.enum';

// Usa el Reflector y el RolesGuard reales sobre la metadata del controlador: si alguien
// quita o rebaja un @Roles, este test lo detecta aunque el caso de uso siga intacto.
type Handler = keyof AdministradoresController;

function crearContexto(handler: Handler, rol: RolNombre): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user: { rol } }) }),
    getHandler: () => AdministradoresController.prototype[handler],
    getClass: () => AdministradoresController,
  } as unknown as ExecutionContext;
}

describe('AdministradoresController (roles)', () => {
  const guard = new RolesGuard(new Reflector());

  // Gestionar administradores es exclusivo del super_admin: un admin podria crear admins de
  // respaldo o cambiarle el email al super_admin y dejarlo sin poder entrar.
  const handlers: Handler[] = [
    'listar',
    'crear',
    'editar',
    'desactivar',
    'reactivar',
    'cambiarRol',
    'restablecerPassword',
  ];

  it.each(handlers)('%s exige super_admin: un admin recibe 403', (handler) => {
    expect(guard.canActivate(crearContexto(handler, RolNombre.ADMIN))).toBe(false);
  });

  it.each(handlers)('%s lo puede usar un super_admin', (handler) => {
    expect(guard.canActivate(crearContexto(handler, RolNombre.SUPER_ADMIN))).toBe(true);
  });
});

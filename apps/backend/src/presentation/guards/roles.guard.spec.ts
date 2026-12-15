import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';
import { RolNombre } from '@domain/enums/rol.enum';
import { ROLES_KEY } from '@presentation/decorators/roles.decorator';
import { CUALQUIER_ROL_AUTENTICADO_KEY } from '@presentation/decorators/cualquier-rol-autenticado.decorator';
import { PUBLICA_KEY } from '@presentation/decorators/publica.decorator';

function crearContexto(rol: string | undefined): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user: rol ? { rol } : undefined }) }),
    getHandler: () => ({}),
    getClass: () => ({}),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  let metadatos: Record<string, unknown>;
  let guard: RolesGuard;

  beforeEach(() => {
    metadatos = {};
    const reflector = {
      getAllAndOverride: jest.fn((clave: string) => metadatos[clave]),
    } as unknown as Reflector;
    guard = new RolesGuard(reflector);
  });

  function requerir(...roles: RolNombre[]): void {
    metadatos[ROLES_KEY] = roles;
  }

  it('deniega por defecto si el endpoint no declara roles (S0.5, P-07)', () => {
    expect(guard.canActivate(crearContexto(RolNombre.ESCANEADOR))).toBe(false);
    expect(guard.canActivate(crearContexto(RolNombre.SUPER_ADMIN))).toBe(false);
  });

  it('@CualquierRolAutenticado() deja pasar a cualquier rol con sesion, incluso uno desconocido', () => {
    metadatos[CUALQUIER_ROL_AUTENTICADO_KEY] = true;
    expect(guard.canActivate(crearContexto(RolNombre.ESCANEADOR))).toBe(true);
    expect(guard.canActivate(crearContexto(RolNombre.CREADOR))).toBe(true);
    expect(guard.canActivate(crearContexto('comprador'))).toBe(true);
  });

  it('@CualquierRolAutenticado() sigue exigiendo un usuario en la request', () => {
    metadatos[CUALQUIER_ROL_AUTENTICADO_KEY] = true;
    expect(guard.canActivate(crearContexto(undefined))).toBe(false);
  });

  it('una ruta @Publica() pasa sin usuario', () => {
    metadatos[PUBLICA_KEY] = true;
    expect(guard.canActivate(crearContexto(undefined))).toBe(true);
  });

  it('un super_admin satisface un endpoint que exige admin', () => {
    requerir(RolNombre.ADMIN);
    expect(guard.canActivate(crearContexto(RolNombre.SUPER_ADMIN))).toBe(true);
  });

  it('un super_admin satisface un endpoint que exige super_admin', () => {
    requerir(RolNombre.SUPER_ADMIN);
    expect(guard.canActivate(crearContexto(RolNombre.SUPER_ADMIN))).toBe(true);
  });

  it('un admin NO satisface un endpoint que exige super_admin', () => {
    requerir(RolNombre.SUPER_ADMIN);
    expect(guard.canActivate(crearContexto(RolNombre.ADMIN))).toBe(false);
  });

  it('un escaneador no satisface ni admin ni super_admin', () => {
    requerir(RolNombre.ADMIN, RolNombre.SUPER_ADMIN);
    expect(guard.canActivate(crearContexto(RolNombre.ESCANEADOR))).toBe(false);
  });

  it('rechaza si no hay usuario en la request', () => {
    requerir(RolNombre.ADMIN);
    expect(guard.canActivate(crearContexto(undefined))).toBe(false);
  });

  it('un creador satisface un endpoint de admin o creador, pero no uno solo de admin', () => {
    requerir(RolNombre.ADMIN, RolNombre.CREADOR);
    expect(guard.canActivate(crearContexto(RolNombre.CREADOR))).toBe(true);
    requerir(RolNombre.ADMIN);
    expect(guard.canActivate(crearContexto(RolNombre.CREADOR))).toBe(false);
  });
});

import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolNombre } from '@domain/enums/rol.enum';
import { satisfaceRoles } from '@application/politicas/politica-acceso';
import { ROLES_KEY } from '@presentation/decorators/roles.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const rolesRequeridos = this.reflector.getAllAndOverride<RolNombre[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!rolesRequeridos || rolesRequeridos.length === 0) {
      return true;
    }

    const usuario = context.switchToHttp().getRequest().user as { rol?: string } | undefined;
    if (!usuario?.rol) {
      return false;
    }

    // La jerarquia (un super_admin cumple lo que exige admin) vive en la politica de acceso.
    return satisfaceRoles(usuario.rol, rolesRequeridos);
  }
}

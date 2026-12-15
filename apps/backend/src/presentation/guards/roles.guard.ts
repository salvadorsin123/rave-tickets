import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolNombre } from '@domain/enums/rol.enum';
import { satisfaceRoles } from '@application/politicas/politica-acceso';
import { ROLES_KEY } from '@presentation/decorators/roles.decorator';
import { CUALQUIER_ROL_AUTENTICADO_KEY } from '@presentation/decorators/cualquier-rol-autenticado.decorator';
import { PUBLICA_KEY } from '@presentation/decorators/publica.decorator';

/**
 * Guard global (APP_GUARD, despues de JwtAuthGuard): denegar por defecto. Una ruta autenticada
 * solo pasa si declara quien puede usarla: @Roles(...) (con la jerarquia de politica-acceso.ts)
 * o @CualquierRolAutenticado(). Las rutas @Publica() no tienen sesion y no se comprueban aqui.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const objetivos = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLICA_KEY, objetivos)) {
      return true;
    }

    const usuario = context.switchToHttp().getRequest().user as { rol?: string } | undefined;
    if (!usuario?.rol) {
      return false;
    }

    const rolesRequeridos = this.reflector.getAllAndOverride<RolNombre[]>(ROLES_KEY, objetivos);
    if (rolesRequeridos && rolesRequeridos.length > 0) {
      // La jerarquia (un super_admin cumple lo que exige admin) vive en la politica de acceso.
      return satisfaceRoles(usuario.rol, rolesRequeridos);
    }

    return this.reflector.getAllAndOverride<boolean>(CUALQUIER_ROL_AUTENTICADO_KEY, objetivos) === true;
  }
}

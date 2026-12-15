import { ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { PUBLICA_KEY } from '@presentation/decorators/publica.decorator';

/**
 * Guard global (APP_GUARD en app.module.ts): toda ruta exige un access token valido salvo las
 * marcadas con @Publica(). Antes se ponia por controlador y una ruta nueva sin @UseGuards
 * quedaba abierta sin que nada lo avisara.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt-access') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const publica = this.reflector.getAllAndOverride<boolean>(PUBLICA_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (publica) {
      return true;
    }
    return super.canActivate(context);
  }
}

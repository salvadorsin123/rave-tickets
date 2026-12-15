import { SetMetadata } from '@nestjs/common';

export const PUBLICA_KEY = 'publica';

/**
 * Marca una ruta (o un controlador entero) como accesible sin sesion. JwtAuthGuard es global
 * (app.module.ts) y deniega por defecto: toda ruta exige un access token valido salvo las que
 * lleven este decorador. Las rutas publicas estan en la lista blanca de rutas-publicas.spec.ts.
 */
export const Publica = () => SetMetadata(PUBLICA_KEY, true);

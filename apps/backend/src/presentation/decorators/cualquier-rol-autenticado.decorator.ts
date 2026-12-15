import { SetMetadata } from '@nestjs/common';

export const CUALQUIER_ROL_AUTENTICADO_KEY = 'cualquierRolAutenticado';

/**
 * Marca una ruta (o un controlador) como accesible para cualquier usuario con sesion, sea cual
 * sea su rol (p. ej. cerrar sesion o cambiar la propia contrasena). RolesGuard es global y
 * deniega por defecto: una ruta autenticada sin @Roles(...) ni este decorador responde 403, para
 * que un endpoint nuevo no quede abierto a los roles del registro abierto (compradores y
 * creadores). Toda ruta autenticada lleva uno de los dos (rutas-publicas.spec.ts lo comprueba).
 */
export const CualquierRolAutenticado = () => SetMetadata(CUALQUIER_ROL_AUTENTICADO_KEY, true);

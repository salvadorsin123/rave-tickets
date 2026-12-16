import { INestApplication, ValidationPipe } from '@nestjs/common';
import { HttpExceptionFilter } from '@presentation/filters/http-exception.filter';

/**
 * Pipe de validacion global. Sin conversion implicita (P-08): con enableImplicitConversion el
 * tipo de TypeScript de cada campo convertia el JSON antes de validar (Boolean("false") === true,
 * Number("") === Number(false) === 0, Number(true) === 1), y cada DTO tenia que acordarse de
 * excluir sus campos uno por uno (V-27, V-33). Ahora el body se valida tal como llega; solo los
 * DTO de query string, donde todo llega como texto, convierten de forma explicita con
 * @Type(() => Number) o @Type(() => Date).
 */
export function crearValidationPipe(): ValidationPipe {
  return new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
}

/**
 * Configuracion comun de la app que tambien necesitan los tests HTTP: main.ts y los specs la
 * comparten para que un test no valide con reglas distintas a las de produccion.
 */
export function configurarApp(app: INestApplication): void {
  app.useGlobalPipes(crearValidationPipe());
  app.useGlobalFilters(new HttpExceptionFilter());
}

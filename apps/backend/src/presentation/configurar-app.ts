import { INestApplication, ValidationPipe } from '@nestjs/common';
import { HttpExceptionFilter } from '@presentation/filters/http-exception.filter';

/** Pipe de validacion global (main.ts y los specs que validan DTO con el pipe). */
export function crearValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
  });
}

/**
 * Configuracion comun de la app que tambien necesitan los tests HTTP: main.ts y los specs la
 * comparten para que un test no valide con reglas distintas a las de produccion.
 */
export function configurarApp(app: INestApplication): void {
  app.useGlobalPipes(crearValidationPipe());
  app.useGlobalFilters(new HttpExceptionFilter());
}

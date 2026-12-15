import {
  ArgumentsHost,
  Catch,
  ConflictException,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { ReglaDeNegocioError } from '@domain/errors/regla-de-negocio.error';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  catch(excepcionOriginal: unknown, host: ArgumentsHost): void {
    // Las reglas de negocio del dominio son errores del cliente (409), no fallos del servidor.
    const exception =
      excepcionOriginal instanceof ReglaDeNegocioError
        ? new ConflictException(excepcionOriginal.message)
        : excepcionOriginal;
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status =
      exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const respuestaExcepcion = exception instanceof HttpException ? exception.getResponse() : null;
    const mensaje =
      typeof respuestaExcepcion === 'string'
        ? respuestaExcepcion
        : ((respuestaExcepcion as { message?: unknown })?.message ?? 'Error interno del servidor');

    if (status === HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(exception instanceof Error ? exception.stack : exception);
    }

    response.status(status).json({
      statusCode: status,
      message: mensaje,
      error: exception instanceof HttpException ? exception.name : 'InternalServerError',
      timestamp: new Date().toISOString(),
      path: request.url,
    });
  }
}

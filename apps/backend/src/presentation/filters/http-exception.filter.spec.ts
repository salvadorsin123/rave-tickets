import { ArgumentsHost, HttpStatus, Logger, NotFoundException } from '@nestjs/common';
import { HttpExceptionFilter } from './http-exception.filter';
import { ReglaDeNegocioError } from '@domain/errors/regla-de-negocio.error';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { EstadoBoleto } from '@domain/enums/estado-boleto.enum';

function crearHost() {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ url: '/prueba' }),
    }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
}

describe('HttpExceptionFilter', () => {
  const filtro = new HttpExceptionFilter();

  it('traduce una regla de negocio del dominio a 409 con su mensaje', () => {
    const { host, status, json } = crearHost();

    filtro.catch(new ReglaDeNegocioError('El evento ya esta cerrado'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: HttpStatus.CONFLICT, message: 'El evento ya esta cerrado' }),
    );
  });

  it('cancelar un boleto ya cancelado termina en 409, no en 500', () => {
    const { host, status } = crearHost();
    const boleto = new BoletoEntity(
      'boleto-1',
      'RV-2026-0001',
      'venta-1',
      'evento-1',
      'hash',
      1,
      0,
      EstadoBoleto.CANCELADO,
      null,
      new Date(),
      new Date(),
    );

    let error: unknown;
    try {
      boleto.cancelar();
    } catch (e) {
      error = e;
    }
    filtro.catch(error, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
  });

  it.each([EstadoBoleto.CANCELADO, EstadoBoleto.REEMBOLSADO])(
    'bloquear por fraude un boleto %s termina en 409 y no cambia su estado',
    (estado) => {
      const { host, status } = crearHost();
      const boleto = new BoletoEntity(
        'boleto-1',
        'RV-2026-0001',
        'venta-1',
        'evento-1',
        'hash',
        1,
        0,
        estado,
        null,
        new Date(),
        new Date(),
      );

      let error: unknown;
      try {
        boleto.bloquearPorFraude();
      } catch (e) {
        error = e;
      }
      filtro.catch(error, host);

      expect(status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
      expect(boleto.estado).toBe(estado);
    },
  );

  it('mantiene el status de las HttpException de Nest', () => {
    const { host, status } = crearHost();

    filtro.catch(new NotFoundException('Boleto no encontrado'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
  });

  it('un Error cualquiera sigue siendo 500 con mensaje generico', () => {
    const { host, status, json } = crearHost();
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    filtro.catch(new Error('detalle interno'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ message: 'Error interno del servidor' }));
  });
});

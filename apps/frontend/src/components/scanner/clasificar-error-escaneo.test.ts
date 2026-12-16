import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api-client';
import { ResultadoEscaneo } from '@/types/enums';
import { clasificarErrorEscaneo } from './clasificar-error-escaneo';
import { ESTILO_NO_VALIDADO, estiloDeResultado } from './estilos-resultado';

// P-23: un error de red, un 401 o un 503 se mostraba como "QR NO VALIDO" y se rechazaba en la
// puerta un boleto valido.
describe('clasificarErrorEscaneo', () => {
  it('401 manda a iniciar sesion', () => {
    expect(clasificarErrorEscaneo(new ApiError('Sesion invalida', 401))).toBe('sesion');
  });

  it.each([500, 502, 503, 504])('%i (servidor o proxy sin backend) se reintenta', (estado) => {
    expect(clasificarErrorEscaneo(new ApiError('Error', estado))).toBe('reintentar');
  });

  it.each([403, 408, 409, 429])('%i se reintenta: no dice nada del boleto', (estado) => {
    expect(clasificarErrorEscaneo(new ApiError('Error', estado))).toBe('reintentar');
  });

  it('sin respuesta HTTP (fetch sin red) se reintenta', () => {
    expect(clasificarErrorEscaneo(new TypeError('Failed to fetch'))).toBe('reintentar');
    expect(clasificarErrorEscaneo(undefined)).toBe('reintentar');
  });

  it.each([400, 404, 422])('%i: el backend rechazo el contenido del QR', (estado) => {
    expect(clasificarErrorEscaneo(new ApiError('uuid must be a UUID', estado))).toBe('invalido');
  });
});

describe('estiloDeResultado', () => {
  it('cada resultado conocido tiene su estilo', () => {
    expect(estiloDeResultado(ResultadoEscaneo.VALIDO).titulo).toBe('ENTRADA VÁLIDA');
    expect(estiloDeResultado(ResultadoEscaneo.INVALIDO).titulo).toBe('QR NO VÁLIDO');
  });

  it('un resultado desconocido no rompe la pantalla: estilo neutro por defecto (P-27)', () => {
    const estilo = estiloDeResultado('ResultadoNuevoDeS1');
    expect(estilo).toBeDefined();
    expect(estilo.titulo).toBe('RESULTADO DESCONOCIDO');
  });

  it('"no se pudo validar" no se parece a "QR no valido"', () => {
    expect(ESTILO_NO_VALIDADO.titulo).toBe('NO SE PUDO VALIDAR — REINTENTA');
    expect(ESTILO_NO_VALIDADO.bg).not.toBe(estiloDeResultado(ResultadoEscaneo.INVALIDO).bg);
  });
});

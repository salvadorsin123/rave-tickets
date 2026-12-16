import { ApiError } from '@/lib/api-client';

/**
 * Que hacer cuando POST /escaneos/validar(-salida) no devuelve un resultado:
 * - 'sesion': la sesion vencio o se revoco (401). Hay que volver a iniciar sesion.
 * - 'reintentar': no se sabe si el boleto es valido (sin red, 5xx/503 del proxy, 429, 408, 409
 *   por alta concurrencia en el CAS, o 403 porque el escaneador ya no esta asignado al evento).
 *   NO es un QR invalido: rechazarlo en la puerta dejaria fuera a quien pago, y si el ingreso si
 *   se registro el reintento responde YA_UTILIZADO.
 * - 'invalido': el backend rechazo el contenido del QR (400 de validacion, 404...): el QR no es
 *   un boleto de RAVE.
 * Los resultados de negocio (YA_UTILIZADO, FRAUDE, OTRO_EVENTO...) llegan con 200 y no pasan por
 * aqui.
 */
export type ClasificacionErrorEscaneo = 'sesion' | 'reintentar' | 'invalido';

const ESTADOS_REINTENTAR = new Set([403, 408, 409, 429]);

export function clasificarErrorEscaneo(error: unknown): ClasificacionErrorEscaneo {
  // Sin ApiError no hubo respuesta HTTP que interpretar (fetch sin red, CORS, JSON roto).
  if (!(error instanceof ApiError)) return 'reintentar';
  if (error.statusCode === 401) return 'sesion';
  if (error.statusCode >= 500 || ESTADOS_REINTENTAR.has(error.statusCode)) return 'reintentar';
  if (error.statusCode >= 400) return 'invalido';
  return 'reintentar';
}

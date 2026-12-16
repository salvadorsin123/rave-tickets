import { ResultadoEscaneo } from '@/types/enums';

export interface EstiloResultado {
  bg: string;
  titulo: string;
  icono: string;
}

const ESTILOS: Record<ResultadoEscaneo, EstiloResultado> = {
  [ResultadoEscaneo.VALIDO]: { bg: 'bg-emerald-600 shadow-neon-green', titulo: 'ENTRADA VÁLIDA', icono: '✅' },
  [ResultadoEscaneo.YA_UTILIZADO]: { bg: 'bg-amber-600 shadow-neon-red', titulo: 'YA FUE UTILIZADA', icono: '❌' },
  [ResultadoEscaneo.INVALIDO]: { bg: 'bg-rose-600 shadow-neon-red', titulo: 'QR NO VÁLIDO', icono: '❌' },
  [ResultadoEscaneo.FRAUDE]: { bg: 'bg-rose-800 shadow-neon-red', titulo: 'BLOQUEADO — POSIBLE FRAUDE', icono: '🚫' },
  [ResultadoEscaneo.SALIDA_VALIDA]: { bg: 'bg-cyan-600 shadow-neon-green', titulo: 'SALIDA REGISTRADA', icono: '🚪' },
  [ResultadoEscaneo.SIN_INGRESOS]: { bg: 'bg-amber-600 shadow-neon-red', titulo: 'NADIE DENTRO', icono: '⚠️' },
  [ResultadoEscaneo.OTRO_EVENTO]: { bg: 'bg-orange-600 shadow-neon-red', titulo: 'BOLETO DE OTRO EVENTO', icono: '⛔' },
  [ResultadoEscaneo.EVENTO_CERRADO]: { bg: 'bg-base-700 shadow-neon-red', titulo: 'EVENTO CERRADO', icono: '🔒' },
  [ResultadoEscaneo.REINGRESO_NO_PERMITIDO]: { bg: 'bg-fuchsia-700 shadow-neon-red', titulo: 'SIN REINGRESO', icono: '🚷' },
  [ResultadoEscaneo.LIMITE_REINGRESOS]: { bg: 'bg-fuchsia-800 shadow-neon-red', titulo: 'LÍMITE DE REINGRESOS', icono: '🚷' },
};

/** No se pudo validar (red, 5xx, 403...): estilo neutro, ni verde ni rojo, para que se reintente. */
export const ESTILO_NO_VALIDADO: EstiloResultado = {
  bg: 'bg-slate-700',
  titulo: 'NO SE PUDO VALIDAR — REINTENTA',
  icono: '🔄',
};

// Un resultado que este frontend no conoce (p. ej. uno nuevo del backend desplegado antes que el
// frontend) se muestra neutro con el mensaje del servidor, en lugar de romper la pantalla (P-27).
const ESTILO_DESCONOCIDO: EstiloResultado = { bg: 'bg-slate-700', titulo: 'RESULTADO DESCONOCIDO', icono: '❔' };

export function estiloDeResultado(resultado: string): EstiloResultado {
  return (ESTILOS as Partial<Record<string, EstiloResultado>>)[resultado] ?? ESTILO_DESCONOCIDO;
}

import { EscaneoEntity } from '@domain/entities/escaneo.entity';
import { ResultadoEscaneo } from '@domain/enums/resultado-escaneo.enum';
import { TipoEscaneo } from '@domain/enums/tipo-escaneo.enum';

/** Respuesta de un escaneo (historial propio, listado de admin y actividad de un escaneador). */
export interface EscaneoResponse {
  id: string;
  boletoId: string;
  escaneadorId: string;
  personasIngresadasEnEsteEscaneo: number;
  resultado: ResultadoEscaneo;
  tipo: TipoEscaneo;
  fechaHora: Date;
  ipAddress: string | null;
  deviceInfo: string | null;
}

/** Lista explicita de campos: un campo nuevo de la entidad no se expone hasta agregarlo aqui. */
export function aEscaneoResponse(escaneo: EscaneoEntity): EscaneoResponse {
  return {
    id: escaneo.id,
    boletoId: escaneo.boletoId,
    escaneadorId: escaneo.escaneadorId,
    personasIngresadasEnEsteEscaneo: escaneo.personasIngresadasEnEsteEscaneo,
    resultado: escaneo.resultado,
    tipo: escaneo.tipo,
    fechaHora: escaneo.fechaHora,
    ipAddress: escaneo.ipAddress,
    deviceInfo: escaneo.deviceInfo,
  };
}

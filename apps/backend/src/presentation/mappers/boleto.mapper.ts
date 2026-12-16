import { BoletoEntity } from '@domain/entities/boleto.entity';

/** Respuesta de un boleto (GET /boletos, acciones sobre boletos y POST /ventas). */
export interface BoletoResponse {
  id: string;
  folio: string;
  ventaId: string;
  eventoId: string;
  personasCompradas: number;
  personasIngresadas: number;
  estado: string;
  pdfUrl: string | null;
}

/** Lista explicita de campos: nunca tokenValidacionHash (con el, cualquiera falsifica el QR). */
export function aBoletoResponse(boleto: BoletoEntity): BoletoResponse {
  return {
    id: boleto.id,
    folio: boleto.folio,
    ventaId: boleto.ventaId,
    eventoId: boleto.eventoId,
    personasCompradas: boleto.personasCompradas,
    personasIngresadas: boleto.personasIngresadas,
    estado: boleto.estado,
    pdfUrl: boleto.pdfUrl,
  };
}

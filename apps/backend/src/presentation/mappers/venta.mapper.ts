import { VentaEntity } from '@domain/entities/venta.entity';

/** Respuesta de una venta de taquilla (GET /ventas y POST /ventas). */
export interface VentaResponse {
  id: string;
  eventoId: string;
  nombreComprador: string;
  email: string | null;
  cantidadPersonas: number;
  montoTotal: number | null;
  registradoPorId: string;
  fechaCompra: Date;
  precioUnitarioAplicado: number | null;
  descuentoAplicado: number;
  esCortesia: boolean;
  motivoCortesia: string | null;
}

/** Lista explicita de campos: un campo nuevo de la entidad no se expone hasta agregarlo aqui. */
export function aVentaResponse(venta: VentaEntity): VentaResponse {
  return {
    id: venta.id,
    eventoId: venta.eventoId,
    nombreComprador: venta.nombreComprador,
    email: venta.email,
    cantidadPersonas: venta.cantidadPersonas,
    montoTotal: venta.montoTotal?.aNumero() ?? null,
    registradoPorId: venta.registradoPorId,
    fechaCompra: venta.fechaCompra,
    precioUnitarioAplicado: venta.precioUnitarioAplicado?.aNumero() ?? null,
    descuentoAplicado: venta.descuentoAplicado.aNumero(),
    esCortesia: venta.esCortesia,
    motivoCortesia: venta.motivoCortesia,
  };
}

import { EstadoEvento } from '../enums/estado-evento.enum';
import { ReglaDeNegocioError } from '../errors/regla-de-negocio.error';
import { Dinero } from '../value-objects/dinero.vo';

/** Mayor importe que cabe en una columna Decimal(10,2) (precioBase, montoTotal). */
export const MONTO_MAXIMO = 99999999.99;

export class EventoEntity {
  constructor(
    public readonly id: string,
    public nombre: string,
    public descripcion: string | null,
    public fecha: Date,
    public lugar: string | null,
    public logoUrl: string | null,
    public imagenFondoUrl: string | null,
    public estado: EstadoEvento,
    public precioBase: number | null,
    public readonly creadoPorId: string,
    public readonly createdAt: Date,
    public updatedAt: Date,
    /** Si es false, la puerta no registra salidas: sin salida no hay cupo para reingresar. */
    public permiteReingreso: boolean = true,
    /** Maximo de salidas registradas por boleto; null = sin limite. */
    public maxReingresos: number | null = null,
  ) {}

  estaActivo(): boolean {
    return this.estado === EstadoEvento.ACTIVO;
  }

  cerrar(): void {
    if (this.estado === EstadoEvento.CERRADO) {
      throw new ReglaDeNegocioError('El evento ya esta cerrado');
    }
    this.estado = EstadoEvento.CERRADO;
  }

  asegurarPermiteVentas(): void {
    if (!this.estaActivo()) {
      throw new ReglaDeNegocioError('No se pueden registrar ventas en un evento cerrado');
    }
  }

  /**
   * Importe de una venta ordinaria con el precio vigente del evento. Se calcula en centavos
   * enteros (Dinero) para no arrastrar errores de coma flotante (19.99 * 3 = 59.970000000000006).
   */
  calcularMontoVenta(cantidadPersonas: number): Dinero {
    if (this.precioBase === null) {
      throw new ReglaDeNegocioError('El evento no tiene precio definido: solo se pueden emitir cortesias');
    }
    const monto = Dinero.desdeDecimal(this.precioBase).multiplicar(cantidadPersonas);
    if (monto.mayorQue(Dinero.desdeDecimal(MONTO_MAXIMO))) {
      throw new ReglaDeNegocioError('El monto total de la venta excede el maximo permitido');
    }
    return monto;
  }
}

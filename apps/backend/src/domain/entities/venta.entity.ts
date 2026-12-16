import { Dinero } from '../value-objects/dinero.vo';

export class VentaEntity {
  constructor(
    public readonly id: string,
    public readonly eventoId: string,
    public readonly nombreComprador: string,
    public readonly email: string | null,
    public readonly cantidadPersonas: number,
    public readonly montoTotal: Dinero | null,
    public readonly registradoPorId: string,
    public readonly fechaCompra: Date,
    // Snapshot financiero al momento de la venta (los defaults son los de la BD).
    public readonly precioUnitarioAplicado: Dinero | null = null,
    public readonly descuentoAplicado: Dinero = Dinero.cero(),
    public readonly esCortesia: boolean = false,
    public readonly motivoCortesia: string | null = null,
  ) {}
}

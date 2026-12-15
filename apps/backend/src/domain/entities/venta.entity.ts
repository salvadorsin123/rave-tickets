export class VentaEntity {
  constructor(
    public readonly id: string,
    public readonly eventoId: string,
    public readonly nombreComprador: string,
    public readonly email: string | null,
    public readonly cantidadPersonas: number,
    public readonly montoTotal: number | null,
    public readonly registradoPorId: string,
    public readonly fechaCompra: Date,
    // Snapshot financiero al momento de la venta (los defaults son los de la BD).
    public readonly precioUnitarioAplicado: number | null = null,
    public readonly descuentoAplicado: number = 0,
    public readonly esCortesia: boolean = false,
    public readonly motivoCortesia: string | null = null,
  ) {}
}

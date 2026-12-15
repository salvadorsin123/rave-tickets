import { EstadoEvento } from '../enums/estado-evento.enum';
import { ReglaDeNegocioError } from '../errors/regla-de-negocio.error';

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
}

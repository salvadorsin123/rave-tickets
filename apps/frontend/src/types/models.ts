import { EstadoBoleto, EstadoEvento, ResultadoEscaneo, RolNombre, TipoEscaneo } from './enums';

export interface UsuarioAutenticado {
  id: string;
  nombre: string;
  email: string;
  rol: RolNombre;
}

export interface UsuarioResponse {
  id: string;
  nombre: string;
  email: string;
  rol: RolNombre;
  activo: boolean;
}

export interface EventoEntity {
  id: string;
  nombre: string;
  descripcion: string | null;
  fecha: string;
  lugar: string | null;
  logoUrl: string | null;
  imagenFondoUrl: string | null;
  estado: EstadoEvento;
  precioBase: number | null;
  permiteReingreso: boolean;
  maxReingresos: number | null;
  creadoPorId: string;
  createdAt: string;
  updatedAt: string;
}

export interface VentaEntity {
  id: string;
  eventoId: string;
  nombreComprador: string;
  email: string | null;
  cantidadPersonas: number;
  montoTotal: number | null;
  registradoPorId: string;
  fechaCompra: string;
  precioUnitarioAplicado: number | null;
  descuentoAplicado: number;
  esCortesia: boolean;
  motivoCortesia: string | null;
}

export interface BoletoResponse {
  id: string;
  folio: string;
  ventaId: string;
  eventoId: string;
  personasCompradas: number;
  personasIngresadas: number;
  estado: EstadoBoleto;
  pdfUrl: string | null;
}

export interface VentaConBoleto {
  venta: VentaEntity;
  boleto: BoletoResponse;
  /** La venta quedo registrada pero el PDF no se pudo generar: hay que regenerarlo. */
  pdfPendiente: boolean;
}

export interface EscaneoEntity {
  id: string;
  boletoId: string;
  escaneadorId: string;
  personasIngresadasEnEsteEscaneo: number;
  resultado: ResultadoEscaneo;
  tipo: TipoEscaneo;
  fechaHora: string;
  ipAddress: string | null;
  deviceInfo: string | null;
}

export interface BitacoraAuditoriaEntity {
  id: string;
  usuarioId: string | null;
  accion: string;
  entidadAfectada: string;
  entidadId: string | null;
  detalles: string | null;
  fechaHora: string;
  ipAddress: string | null;
  usuarioNombre: string | null;
  usuarioEmail: string | null;
}

export interface ResultadoValidacionDto {
  resultado: ResultadoEscaneo;
  mensaje: string;
  evento?: {
    id: string;
    nombre: string;
  };
  boleto?: {
    folio: string;
    nombreComprador: string;
    personasCompradas: number;
    personasIngresadas: number;
    fechaCompra: string;
  };
  primerIngreso?: {
    fechaHora: string;
    escaneadorNombre: string;
  };
}

export interface VentasPorPeriodo {
  etiqueta: string;
  total: number;
}

export interface IngresoPorEvento {
  eventoId: string;
  nombreEvento: string;
  total: number;
}

export interface EscaneadorRanking {
  escaneadorId: string;
  nombre: string;
  total: number;
}

export interface ActividadReciente {
  descripcion: string;
  fechaHora: string;
}

export interface EstadisticasDashboard {
  ventasTotales: number;
  ingresosTotales: number;
  boletosVendidos: number;
  asistentesEsperados: number;
  asistentesIngresados: number;
  porcentajeAsistencia: number;
  boletosPendientes: number;
  boletosCancelados: number;
  boletosReembolsados: number;
  ventasPorDia: VentasPorPeriodo[];
  ventasPorHora: VentasPorPeriodo[];
  ingresosPorEvento: IngresoPorEvento[];
  topEscaneadores: EscaneadorRanking[];
  actividadReciente: ActividadReciente[];
}

export interface ApiErrorBody {
  statusCode: number;
  message: string | string[];
  error: string;
  timestamp: string;
  path: string;
}

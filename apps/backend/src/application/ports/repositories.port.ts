import { BitacoraAuditoriaEntity } from '@domain/entities/bitacora-auditoria.entity';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { ConfiguracionEntity } from '@domain/entities/configuracion.entity';
import { EscaneoEntity } from '@domain/entities/escaneo.entity';
import { EventoEntity } from '@domain/entities/evento.entity';
import { UsuarioEntity } from '@domain/entities/usuario.entity';
import { VentaEntity } from '@domain/entities/venta.entity';
import { EstadoBoleto } from '@domain/enums/estado-boleto.enum';
import { EstadoEvento } from '@domain/enums/estado-evento.enum';
import { RolNombre } from '@domain/enums/rol.enum';
import { Dinero } from '@domain/value-objects/dinero.vo';

export const USUARIO_REPOSITORY = Symbol('USUARIO_REPOSITORY');
export const EVENTO_REPOSITORY = Symbol('EVENTO_REPOSITORY');
export const VENTA_REPOSITORY = Symbol('VENTA_REPOSITORY');
export const BOLETO_REPOSITORY = Symbol('BOLETO_REPOSITORY');
export const ESCANEO_REPOSITORY = Symbol('ESCANEO_REPOSITORY');
export const CONFIGURACION_REPOSITORY = Symbol('CONFIGURACION_REPOSITORY');
export const BITACORA_REPOSITORY = Symbol('BITACORA_REPOSITORY');
export const EVENTO_ESCANEADOR_REPOSITORY = Symbol('EVENTO_ESCANEADOR_REPOSITORY');

export interface CrearUsuarioData {
  nombre: string;
  email: string;
  passwordHash: string;
  rolNombre: RolNombre;
}

export interface UsuarioRepositoryPort {
  findById(id: string): Promise<UsuarioEntity | null>;
  /** Igualdad exacta: el email llega ya normalizado por los DTO (V-30); nada de ILIKE (V-31). */
  findByEmail(email: string): Promise<UsuarioEntity | null>;
  findAllByRol(rolNombre: RolNombre): Promise<UsuarioEntity[]>;
  create(data: CrearUsuarioData): Promise<UsuarioEntity>;
  /**
   * Cada escritura toca solo sus columnas: nada se reescribe con valores leidos antes. Asi,
   * editar el nombre no devuelve un hash viejo ni reactiva a un usuario desactivado en paralelo.
   * Los que invalidan sesiones incrementan tokenVersion de forma atomica (no se pierden bumps).
   */
  actualizarDatos(usuarioId: string, datos: { nombre?: string; email?: string }): Promise<UsuarioEntity>;
  /** Nuevo hash e invalida las sesiones vigentes en la misma escritura. */
  cambiarPassword(usuarioId: string, passwordHash: string): Promise<void>;
  /** activo=false e invalida las sesiones vigentes en la misma escritura. */
  desactivar(usuarioId: string): Promise<void>;
  reactivar(usuarioId: string): Promise<void>;
  invalidarSesiones(usuarioId: string): Promise<void>;
  cambiarRol(usuarioId: string, nuevoRolNombre: RolNombre): Promise<UsuarioEntity>;
}

export interface CrearEventoData {
  nombre: string;
  descripcion: string | null;
  fecha: Date;
  lugar: string | null;
  logoUrl: string | null;
  imagenFondoUrl: string | null;
  precioBase: number | null;
  permiteReingreso: boolean;
  maxReingresos: number | null;
  creadoPorId: string;
}

export interface FiltroEventos {
  estado?: EstadoEvento;
  /** Solo los eventos de este creador. */
  creadoPorId?: string;
}

export interface EventoRepositoryPort {
  findById(id: string): Promise<EventoEntity | null>;
  findAll(filtro?: FiltroEventos): Promise<EventoEntity[]>;
  create(data: CrearEventoData): Promise<EventoEntity>;
  /** Guarda solo los campos editables; nunca el estado (ese va por `cambiarEstado`). */
  update(evento: EventoEntity): Promise<EventoEntity>;
  /**
   * Compare-and-swap: pasa el evento a `nuevo` solo si sigue en `esperado`. Devuelve false si
   * otro cambio concurrente ya lo movio (o el evento no existe).
   */
  cambiarEstado(eventoId: string, esperado: EstadoEvento, nuevo: EstadoEvento): Promise<boolean>;
}

/**
 * Asignacion de escaneadores a eventos. Un escaneador solo puede validar boletos de los
 * eventos en los que esta asignado; sin asignacion no puede escanear nada.
 */
export interface EventoEscaneadorRepositoryPort {
  findEscaneadorIds(eventoId: string): Promise<string[]>;
  findEventoIds(usuarioId: string): Promise<string[]>;
  estaAsignado(eventoId: string, usuarioId: string): Promise<boolean>;
  /** Sustituye por completo la lista de escaneadores asignados al evento. */
  reemplazar(eventoId: string, usuarioIds: string[]): Promise<void>;
}

export interface CrearVentaData {
  eventoId: string;
  nombreComprador: string;
  email: string | null;
  cantidadPersonas: number;
  /** Calculado en el servidor; 0 en cortesias. Junto con los tres siguientes es el snapshot financiero. */
  montoTotal: Dinero;
  precioUnitarioAplicado: Dinero | null;
  esCortesia: boolean;
  motivoCortesia: string | null;
  registradoPorId: string;
}

export interface FiltroVentas {
  eventoId?: string;
  /** Solo las ventas de eventos de este creador. */
  eventoCreadoPorId?: string;
  desde?: Date;
  hasta?: Date;
}

export interface VentaRepositoryPort {
  findById(id: string): Promise<VentaEntity | null>;
  findAll(filtro?: FiltroVentas): Promise<VentaEntity[]>;
  /**
   * Crea la venta y su boleto en una sola transaccion, con el siguiente folio del anio
   * tomado de un contador atomico. Si algo falla no queda ni la venta ni el boleto, y dos
   * ventas simultaneas nunca reciben el mismo folio. El boleto nace sin PDF.
   */
  registrarConBoleto(
    data: CrearVentaData,
    tokenValidacionHash: string,
  ): Promise<{ venta: VentaEntity; boleto: BoletoEntity }>;
}

export interface FiltroBoletos {
  eventoId?: string;
  /** Solo los boletos de eventos de este creador. */
  eventoCreadoPorId?: string;
  estado?: EstadoBoleto;
  busqueda?: string;
}

export interface BoletoRepositoryPort {
  findById(id: string): Promise<BoletoEntity | null>;
  findByVentaId(ventaId: string): Promise<BoletoEntity | null>;
  findAll(filtro?: FiltroBoletos): Promise<BoletoEntity[]>;
  /**
   * Guarda pdfUrl solo si el boleto sigue con `tokenValidacionHash` (el del token cuyo QR va
   * en ese PDF). Devuelve false si otra regeneracion ya roto el token: ese PDF no vale.
   */
  asignarPdfUrl(boletoId: string, pdfUrl: string, tokenValidacionHash: string): Promise<boolean>;
  /**
   * Sustituye el hash del token (el QR anterior deja de valer) y borra pdfUrl, en una sola
   * escritura y solo si el boleto no esta cancelado, reembolsado ni bloqueado. Devuelve
   * false si no actualizo nada (boleto inexistente o en estado terminal).
   */
  rotarToken(boletoId: string, nuevoTokenValidacionHash: string): Promise<boolean>;
  /**
   * Compare-and-swap para cancelar, reembolsar o bloquear: solo cambia el estado si el
   * boleto sigue con el `estadoEsperado` y las `personasIngresadasEsperadas` que leyo el
   * llamador. Nunca escribe personasIngresadas, asi que no puede borrar un ingreso
   * concurrente. Devuelve false si el boleto cambio entre la lectura y la escritura.
   */
  cambiarEstadoAtomico(
    boletoId: string,
    estadoEsperado: EstadoBoleto,
    personasIngresadasEsperadas: number,
    nuevoEstado: EstadoBoleto,
  ): Promise<boolean>;
  /**
   * Compare-and-swap: solo aplica el cambio si `personasIngresadasEsperadas`
   * coincide con el valor actual en BD. Devuelve false si hubo una escritura
   * concurrente o si el boleto ya esta en un estado terminal (cancelado, reembolsado o
   * bloqueado); el llamador debe reintentar releyendo el boleto. Sirve tanto
   * para incrementos (entrada) como decrementos (salida): el metodo solo
   * escribe el valor absoluto `nuevasPersonasIngresadas` que el llamador calculo.
   * Con `salida` es una salida: incrementa salidasRegistradas en la misma escritura y, si
   * `maxSalidas` no es null, solo aplica si salidasRegistradas < maxSalidas (devuelve false
   * si otra salida concurrente ya alcanzo el limite).
   */
  actualizarIngresoAtomico(
    boletoId: string,
    personasIngresadasEsperadas: number,
    nuevasPersonasIngresadas: number,
    nuevoEstado: EstadoBoleto,
    salida?: { maxSalidas: number | null },
  ): Promise<boolean>;
}

export interface CrearEscaneoData {
  boletoId: string;
  escaneadorId: string;
  personasIngresadasEnEsteEscaneo: number;
  resultado: string;
  tipo: string;
  ipAddress: string | null;
  deviceInfo: string | null;
}

export interface FiltroEscaneos {
  escaneadorId?: string;
  boletoId?: string;
  eventoId?: string;
}

export interface EscaneoRepositoryPort {
  create(data: CrearEscaneoData): Promise<EscaneoEntity>;
  findAll(filtro?: FiltroEscaneos): Promise<EscaneoEntity[]>;
  primerIngresoDe(boletoId: string): Promise<EscaneoEntity | null>;
  contarPorEscaneador(escaneadorId: string): Promise<number>;
  topEscaneadores(eventoId?: string, limite?: number): Promise<{ escaneadorId: string; total: number }[]>;
}

export interface ConfiguracionRepositoryPort {
  findByEvento(eventoId: string | null): Promise<ConfiguracionEntity[]>;
  upsert(eventoId: string | null, clave: string, valor: string | null): Promise<ConfiguracionEntity>;
  duplicar(eventoOrigenId: string, eventoDestinoId: string): Promise<void>;
}

export interface RegistrarBitacoraData {
  usuarioId: string | null;
  accion: string;
  entidadAfectada: string;
  entidadId: string | null;
  detalles: string | null;
  ipAddress: string | null;
}

export interface ContextoAccion {
  ejecutadoPorId: string;
  ipAddress: string | null;
}

/**
 * Contexto para acciones que mutan/consultan a OTRO usuario por id. `rolesPermitidos`
 * declara que roles puede gestionar el endpoint invocador; el use-case exige que el
 * usuario objetivo pertenezca a ese conjunto. Es obligatorio (no opcional) para que el
 * compilador fuerce a cada endpoint a acotar su alcance y no se pueda, por ejemplo,
 * resetear la contrasena de un super_admin desde la ruta de escaneadores.
 */
export interface ContextoAccionSobreUsuario extends ContextoAccion {
  rolesPermitidos: RolNombre[];
}

export interface FiltroBitacora {
  entidadAfectada?: string;
  entidadId?: string;
  usuarioId?: string;
  desde?: Date;
  hasta?: Date;
}

export interface BitacoraRepositoryPort {
  registrar(data: RegistrarBitacoraData): Promise<void>;
  findAll(filtro?: FiltroBitacora): Promise<BitacoraAuditoriaEntity[]>;
}

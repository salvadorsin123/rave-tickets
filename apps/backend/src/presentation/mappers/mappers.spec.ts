import { BitacoraAuditoriaEntity } from '@domain/entities/bitacora-auditoria.entity';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { EscaneoEntity } from '@domain/entities/escaneo.entity';
import { EventoEntity } from '@domain/entities/evento.entity';
import { UsuarioEntity } from '@domain/entities/usuario.entity';
import { VentaEntity } from '@domain/entities/venta.entity';
import { EstadoBoleto } from '@domain/enums/estado-boleto.enum';
import { EstadoEvento } from '@domain/enums/estado-evento.enum';
import { ResultadoEscaneo } from '@domain/enums/resultado-escaneo.enum';
import { RolNombre } from '@domain/enums/rol.enum';
import { TipoEscaneo } from '@domain/enums/tipo-escaneo.enum';
import { AuditoriaController } from '@presentation/controllers/auditoria.controller';
import { BoletosController } from '@presentation/controllers/boletos.controller';
import { EscaneosController } from '@presentation/controllers/escaneos.controller';
import { EventosController } from '@presentation/controllers/eventos.controller';
import { UsuariosController } from '@presentation/controllers/usuarios.controller';
import { VentasController } from '@presentation/controllers/ventas.controller';
import { aBitacoraResponse } from './bitacora.mapper';
import { aBoletoResponse } from './boleto.mapper';
import { aEscaneoResponse } from './escaneo.mapper';
import { aEventoResponse } from './evento.mapper';
import { aUsuarioResponse } from './usuario.mapper';
import { aVentaResponse } from './venta.mapper';
import { Dinero } from '@domain/value-objects/dinero.vo';

/** Copia plana de un objeto sin las claves indicadas. */
function sin(objeto: object, ...claves: string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(objeto).filter(([clave]) => !claves.includes(clave)));
}

const fecha = new Date('2027-01-15T22:00:00Z');

const evento = new EventoEntity(
  'evento-1',
  'Rave',
  null,
  fecha,
  'Foro',
  'eventos-logos/logo.png',
  null,
  EstadoEvento.ACTIVO,
  150,
  'creador-1',
  fecha,
  fecha,
  true,
  2,
);
const venta = new VentaEntity(
  'venta-1',
  'evento-1',
  'Ana',
  null,
  2,
  Dinero.desdeDecimal(300),
  'admin-1',
  fecha,
  Dinero.desdeDecimal(150),
  Dinero.cero(),
  false,
  null,
);
const boleto = new BoletoEntity(
  'boleto-1',
  'RAVE-000001',
  'venta-1',
  'evento-1',
  'hash-del-token',
  2,
  0,
  EstadoBoleto.PENDIENTE,
  'boletos/RAVE-000001.pdf',
  fecha,
  fecha,
  0,
);
const usuario = new UsuarioEntity(
  'usuario-1',
  'Ana',
  'ana@rave.local',
  'hash-de-password',
  'rol-1',
  RolNombre.ESCANEADOR,
  true,
  fecha,
  fecha,
  7,
);
const escaneo = new EscaneoEntity(
  'escaneo-1',
  'boleto-1',
  'usuario-1',
  1,
  ResultadoEscaneo.VALIDO,
  TipoEscaneo.ENTRADA,
  fecha,
  '10.0.0.1',
  'Chrome',
);
const registro = new BitacoraAuditoriaEntity(
  'registro-1',
  'admin-1',
  'VENTA_CORTESIA',
  'Venta',
  'venta-1',
  'Folio RAVE-000001',
  fecha,
  '10.0.0.1',
  'Admin',
  'admin@rave.local',
);

// P-15: cada mapper es una lista explicita de campos. Un campo nuevo de la entidad (p. ej. los
// de S1 o S3) no llega al cliente hasta que alguien lo agrega a mano aqui y al mapper.
describe('mappers de respuesta (P-15)', () => {
  it('boleto: sin tokenValidacionHash ni campos internos', () => {
    expect(aBoletoResponse(boleto)).toEqual({
      id: 'boleto-1',
      folio: 'RAVE-000001',
      ventaId: 'venta-1',
      eventoId: 'evento-1',
      personasCompradas: 2,
      personasIngresadas: 0,
      estado: EstadoBoleto.PENDIENTE,
      pdfUrl: 'boletos/RAVE-000001.pdf',
    });
  });

  it('usuario: sin passwordHash, rolId ni tokenVersion', () => {
    expect(aUsuarioResponse(usuario)).toEqual({
      id: 'usuario-1',
      nombre: 'Ana',
      email: 'ana@rave.local',
      rol: RolNombre.ESCANEADOR,
      activo: true,
    });
  });

  it('evento: los campos que usa el panel (types/models.ts del frontend)', () => {
    expect(Object.keys(aEventoResponse(evento)).sort()).toEqual(
      [
        'id',
        'nombre',
        'descripcion',
        'fecha',
        'lugar',
        'logoUrl',
        'imagenFondoUrl',
        'estado',
        'precioBase',
        'permiteReingreso',
        'maxReingresos',
      ].sort(),
    );
    expect(aEventoResponse(evento)).toMatchObject({ precioBase: 150, maxReingresos: 2, fecha });
  });

  it('venta, escaneo y bitacora: copian sus campos a un objeto plano', () => {
    // Los importes Dinero se responden como número en pesos, igual que antes de P-04.
    // registradoPorId (venta) e ipAddress/deviceInfo (escaneo) no se exponen: la UI no los usa.
    expect(aVentaResponse(venta)).toEqual({
      ...sin(venta, 'registradoPorId'),
      montoTotal: 300,
      precioUnitarioAplicado: 150,
      descuentoAplicado: 0,
    });
    expect(aEscaneoResponse(escaneo)).toEqual(sin(escaneo, 'ipAddress', 'deviceInfo'));
    expect(aBitacoraResponse(registro)).toEqual({ ...registro });
  });

  it('no expone datos internos: creador y fechas del evento, quien registro la venta, IP del escaneo', () => {
    expect(aEventoResponse(evento)).not.toHaveProperty('creadoPorId');
    expect(aEventoResponse(evento)).not.toHaveProperty('createdAt');
    expect(aVentaResponse(venta)).not.toHaveProperty('registradoPorId');
    expect(aEscaneoResponse(escaneo)).not.toHaveProperty('ipAddress');
    expect(aEscaneoResponse(escaneo)).not.toHaveProperty('deviceInfo');
  });

  it('ningun mapper devuelve la entidad (ni una instancia de su clase)', () => {
    expect(aBoletoResponse(boleto)).not.toBeInstanceOf(BoletoEntity);
    expect(aUsuarioResponse(usuario)).not.toBeInstanceOf(UsuarioEntity);
    expect(aEventoResponse(evento)).not.toBeInstanceOf(EventoEntity);
    expect(aVentaResponse(venta)).not.toBeInstanceOf(VentaEntity);
    expect(aEscaneoResponse(escaneo)).not.toBeInstanceOf(EscaneoEntity);
    expect(aBitacoraResponse(registro)).not.toBeInstanceOf(BitacoraAuditoriaEntity);
  });
});

/** El controlador con solo los casos de uso que el test necesita (sin Nest ni BD). */
function controlador<T>(clase: abstract new (...args: never[]) => T, casosDeUso: Record<string, unknown>): T {
  return Object.assign(Object.create(clase.prototype), casosDeUso) as T;
}

const devuelve = (valor: unknown) => ({ execute: jest.fn().mockResolvedValue(valor) });
const ADMIN = { sub: 'admin-1', rol: RolNombre.ADMIN, tokenVersion: 0 };

// Antes varios endpoints devolvian la entidad tal cual: cualquier campo que se agregara a la
// entidad (o a su constructor) salia en la respuesta sin que nadie lo decidiera.
describe('los endpoints responden con el mapper, no con la entidad (P-15)', () => {
  it('eventos: listar, obtener, crear y cerrar', async () => {
    const ctrl = controlador(EventosController, {
      consultarEventosUseCase: {
        execute: jest.fn().mockResolvedValue([evento]),
        obtenerPorId: jest.fn().mockResolvedValue(evento),
      },
      crearEventoUseCase: devuelve(evento),
      cerrarEventoUseCase: devuelve(evento),
    });

    const [listado] = await ctrl.listar({}, ADMIN);
    expect(listado).not.toBeInstanceOf(EventoEntity);
    expect(listado).toEqual(aEventoResponse(evento));
    expect(await ctrl.obtener('evento-1', ADMIN)).not.toBeInstanceOf(EventoEntity);
    expect(await ctrl.crear({} as never, ADMIN)).not.toBeInstanceOf(EventoEntity);
    expect(await ctrl.cerrar('evento-1', ADMIN)).not.toBeInstanceOf(EventoEntity);
  });

  it('ventas: listar, obtener y registrar (la venta del POST tambien pasa por el mapper)', async () => {
    const ctrl = controlador(VentasController, {
      consultarVentasUseCase: {
        execute: jest.fn().mockResolvedValue([venta]),
        obtenerPorId: jest.fn().mockResolvedValue(venta),
      },
      registrarVentaUseCase: devuelve({ venta, boleto, pdfPendiente: false }),
    });

    const [listado] = await ctrl.listar({}, ADMIN);
    expect(listado).not.toBeInstanceOf(VentaEntity);
    expect(await ctrl.obtener('venta-1', ADMIN)).not.toBeInstanceOf(VentaEntity);

    const registrada = await ctrl.registrar({} as never, ADMIN, { ip: '10.0.0.1' } as never);
    expect(registrada.venta).not.toBeInstanceOf(VentaEntity);
    expect(registrada.boleto).not.toHaveProperty('tokenValidacionHash');
    expect(registrada).toEqual({
      venta: aVentaResponse(venta),
      boleto: aBoletoResponse(boleto),
      pdfPendiente: false,
    });
  });

  it('boletos: listar sin tokenValidacionHash', async () => {
    const ctrl = controlador(BoletosController, { consultarBoletosUseCase: devuelve([boleto]) });

    const [listado] = await ctrl.listar({}, ADMIN);
    expect(listado).not.toHaveProperty('tokenValidacionHash');
  });

  it('escaneos: mis-eventos, historial propio y listado', async () => {
    const ctrl = controlador(EscaneosController, {
      consultarMisEventosUseCase: devuelve([evento]),
      historialPersonalUseCase: devuelve([escaneo]),
      consultarEscaneosUseCase: devuelve([escaneo]),
    });

    expect((await ctrl.misEventos(ADMIN))[0]).not.toBeInstanceOf(EventoEntity);
    expect((await ctrl.historialPropio(ADMIN))[0]).not.toBeInstanceOf(EscaneoEntity);
    expect((await ctrl.listar({}))[0]).not.toBeInstanceOf(EscaneoEntity);
  });

  it('usuarios: la actividad de un escaneador; auditoria: la bitacora', async () => {
    const usuarios = controlador(UsuariosController, {
      consultarActividadEscaneadorUseCase: devuelve([escaneo]),
      listarEscaneadoresUseCase: devuelve([usuario]),
    });
    expect((await usuarios.actividad('usuario-1'))[0]).not.toBeInstanceOf(EscaneoEntity);
    expect((await usuarios.listar())[0]).not.toHaveProperty('passwordHash');

    const auditoria = controlador(AuditoriaController, { consultarBitacoraUseCase: devuelve([registro]) });
    expect((await auditoria.listar({}))[0]).not.toBeInstanceOf(BitacoraAuditoriaEntity);
  });
});

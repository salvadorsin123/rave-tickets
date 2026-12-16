import { ArgumentsHost, ConflictException, ForbiddenException, HttpStatus, Logger } from '@nestjs/common';
import { ValidarEntradaUseCase } from './validar-entrada.use-case';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { EventoEntity } from '@domain/entities/evento.entity';
import { EstadoEvento } from '@domain/enums/estado-evento.enum';
import { RolNombre } from '@domain/enums/rol.enum';
import { VentaEntity } from '@domain/entities/venta.entity';
import { EstadoBoleto } from '@domain/enums/estado-boleto.enum';
import { ResultadoEscaneo } from '@domain/enums/resultado-escaneo.enum';
import { TokenValidacion } from '@domain/value-objects/token-validacion.vo';
import {
  BoletoRepositoryPort,
  BitacoraRepositoryPort,
  EscaneoRepositoryPort,
  EventoEscaneadorRepositoryPort,
  EventoRepositoryPort,
  UsuarioRepositoryPort,
  VentaRepositoryPort,
} from '@application/ports/repositories.port';
import { TransaccionPort } from '@application/ports/transaccion.port';
import { HttpExceptionFilter } from '@presentation/filters/http-exception.filter';

const TOKEN_PLANO = 'token-de-prueba';
const TOKEN_HASH = TokenValidacion.hashear(TOKEN_PLANO);

interface BoletoOverrides {
  personasIngresadas?: number;
  estado?: EstadoBoleto;
}

function crearBoleto(overrides: BoletoOverrides = {}): BoletoEntity {
  return new BoletoEntity(
    'boleto-1',
    'RV-2026-0001',
    'venta-1',
    'evento-1',
    TOKEN_HASH,
    2,
    overrides.personasIngresadas ?? 0,
    overrides.estado ?? EstadoBoleto.PENDIENTE,
    null,
    new Date('2026-01-01T00:00:00Z'),
    new Date('2026-01-01T00:00:00Z'),
  );
}

const EVENTO_ID = 'evento-1';

function crearEvento(estado: EstadoEvento = EstadoEvento.ACTIVO, id: string = EVENTO_ID): EventoEntity {
  return new EventoEntity(
    id,
    'Evento de prueba',
    null,
    new Date('2026-01-15T22:00:00Z'),
    null,
    null,
    null,
    estado,
    500,
    'admin-1',
    new Date('2026-01-01T00:00:00Z'),
    new Date('2026-01-01T00:00:00Z'),
  );
}

const CONTEXTO = {
  escaneadorId: 'escaneador-1',
  rol: RolNombre.ESCANEADOR,
  ipAddress: '127.0.0.1',
  deviceInfo: 'jest',
};

// Transaccion simulada: marca cuando se esta dentro de ejecutar() y propaga el rechazo de fn,
// que es lo que hace que Prisma revierta la transaccion real.
let dentroDeTransaccion = false;
let llamadasEnTransaccion: string[] = [];
function crearTransaccion(): jest.Mocked<TransaccionPort> {
  return {
    ejecutar: jest.fn(async <T>(fn: () => Promise<T>): Promise<T> => {
      dentroDeTransaccion = true;
      try {
        return await fn();
      } finally {
        dentroDeTransaccion = false;
      }
    }),
  } as unknown as jest.Mocked<TransaccionPort>;
}

// Status HTTP con el que el filtro global responderia a ese error.
function statusTrasFiltro(error: unknown): number {
  const status = jest.fn().mockReturnValue({ json: jest.fn() });
  const host = {
    switchToHttp: () => ({ getResponse: () => ({ status }), getRequest: () => ({ url: '/prueba' }) }),
  } as unknown as ArgumentsHost;
  new HttpExceptionFilter().catch(error, host);
  return status.mock.calls[0][0] as number;
}

describe('ValidarEntradaUseCase', () => {
  let transaccion: jest.Mocked<TransaccionPort>;
  let boletoRepository: jest.Mocked<BoletoRepositoryPort>;
  let ventaRepository: jest.Mocked<VentaRepositoryPort>;
  let escaneoRepository: jest.Mocked<EscaneoRepositoryPort>;
  let bitacoraRepository: jest.Mocked<BitacoraRepositoryPort>;
  let usuarioRepository: jest.Mocked<UsuarioRepositoryPort>;
  let eventoRepository: jest.Mocked<EventoRepositoryPort>;
  let eventoEscaneadorRepository: jest.Mocked<EventoEscaneadorRepositoryPort>;
  let useCase: ValidarEntradaUseCase;

  beforeEach(() => {
    transaccion = crearTransaccion();
    llamadasEnTransaccion = [];
    boletoRepository = {
      findById: jest.fn(),
      findByVentaId: jest.fn(),
      findAll: jest.fn(),
      asignarPdfUrl: jest.fn(),
      rotarToken: jest.fn(),
      cambiarEstadoAtomico: jest.fn(),
      actualizarIngresoAtomico: jest.fn(),
    };
    ventaRepository = {
      findById: jest.fn(),
      findAll: jest.fn(),
      registrarConBoleto: jest.fn(),
    };
    escaneoRepository = {
      create: jest.fn(),
      findAll: jest.fn(),
      primerIngresoDe: jest.fn(),
      contarPorEscaneador: jest.fn(),
      topEscaneadores: jest.fn(),
    };
    bitacoraRepository = { registrar: jest.fn(), findAll: jest.fn() };
    eventoRepository = {
      findById: jest.fn().mockResolvedValue(crearEvento()),
      findAll: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      cambiarEstado: jest.fn(),
    };
    eventoEscaneadorRepository = {
      findEscaneadorIds: jest.fn(),
      findEventoIds: jest.fn(),
      estaAsignado: jest.fn().mockResolvedValue(true),
      reemplazar: jest.fn(),
    };
    usuarioRepository = {
      findById: jest.fn(),
      findByEmail: jest.fn(),
      findAllByRol: jest.fn(),
      create: jest.fn(),
      actualizarDatos: jest.fn(),
      cambiarPassword: jest.fn(),
      desactivar: jest.fn(),
      reactivar: jest.fn(),
      invalidarSesiones: jest.fn(),
      cambiarRol: jest.fn(),
    };

    useCase = new ValidarEntradaUseCase(
      boletoRepository,
      ventaRepository,
      escaneoRepository,
      bitacoraRepository,
      usuarioRepository,
      eventoRepository,
      eventoEscaneadorRepository,
      transaccion,
    );
  });

  it('responde QR NO VALIDO cuando el boleto no existe', async () => {
    boletoRepository.findById.mockResolvedValue(null);

    const resultado = await useCase.execute(
      { eventoId: EVENTO_ID, uuid: 'no-existe', token: TOKEN_PLANO },
      CONTEXTO,
    );

    expect(resultado.resultado).toBe(ResultadoEscaneo.INVALIDO);
    expect(bitacoraRepository.registrar).toHaveBeenCalledTimes(1);
    expect(escaneoRepository.create).not.toHaveBeenCalled();
  });

  it('responde QR NO VALIDO cuando el token no coincide con el hash almacenado', async () => {
    boletoRepository.findById.mockResolvedValue(crearBoleto());

    const resultado = await useCase.execute(
      { eventoId: EVENTO_ID, uuid: 'boleto-1', token: 'token-incorrecto' },
      CONTEXTO,
    );

    expect(resultado.resultado).toBe(ResultadoEscaneo.INVALIDO);
    expect(escaneoRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ resultado: ResultadoEscaneo.INVALIDO }),
    );
  });

  it('responde FRAUDE cuando el boleto esta en un estado terminal', async () => {
    boletoRepository.findById.mockResolvedValue(crearBoleto({ estado: EstadoBoleto.CANCELADO }));

    const resultado = await useCase.execute(
      { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO },
      CONTEXTO,
    );

    expect(resultado.resultado).toBe(ResultadoEscaneo.FRAUDE);
  });

  it('responde YA UTILIZADO cuando no queda cupo disponible', async () => {
    const boleto = crearBoleto({ personasIngresadas: 2 });
    boletoRepository.findById.mockResolvedValue(boleto);
    escaneoRepository.primerIngresoDe.mockResolvedValue(null);

    const resultado = await useCase.execute(
      { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO },
      CONTEXTO,
    );

    expect(resultado.resultado).toBe(ResultadoEscaneo.YA_UTILIZADO);
  });

  it('registra el ingreso completo y responde VALIDO', async () => {
    const boleto = crearBoleto();
    boletoRepository.findById.mockResolvedValue(boleto);
    boletoRepository.actualizarIngresoAtomico.mockResolvedValue(true);
    ventaRepository.findById.mockResolvedValue(
      new VentaEntity('venta-1', 'evento-1', 'Juan Perez', null, 2, null, 'admin-1', new Date()),
    );

    const resultado = await useCase.execute(
      { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO },
      CONTEXTO,
    );

    expect(resultado.resultado).toBe(ResultadoEscaneo.VALIDO);
    expect(resultado.boleto?.personasIngresadas).toBe(2);
    expect(boletoRepository.actualizarIngresoAtomico).toHaveBeenCalledWith(
      'boleto-1',
      0,
      2,
      EstadoBoleto.UTILIZADO,
    );
  });

  it('registra un ingreso parcial cuando se especifica personasIngresan', async () => {
    const boleto = crearBoleto();
    boletoRepository.findById.mockResolvedValue(boleto);
    boletoRepository.actualizarIngresoAtomico.mockResolvedValue(true);
    ventaRepository.findById.mockResolvedValue(
      new VentaEntity('venta-1', 'evento-1', 'Juan Perez', null, 2, null, 'admin-1', new Date()),
    );

    const resultado = await useCase.execute(
      { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO, personasIngresan: 1 },
      CONTEXTO,
    );

    expect(resultado.resultado).toBe(ResultadoEscaneo.VALIDO);
    expect(resultado.boleto?.personasIngresadas).toBe(1);
    expect(boletoRepository.actualizarIngresoAtomico).toHaveBeenCalledWith(
      'boleto-1',
      0,
      1,
      EstadoBoleto.PARCIALMENTE_UTILIZADO,
    );
  });

  it('reintenta el compare-and-swap si una escritura concurrente le gana la carrera', async () => {
    const boletoInicial = crearBoleto();
    const boletoRecargado = crearBoleto({
      personasIngresadas: 1,
      estado: EstadoBoleto.PARCIALMENTE_UTILIZADO,
    });
    boletoRepository.findById.mockResolvedValueOnce(boletoInicial).mockResolvedValueOnce(boletoRecargado);
    boletoRepository.actualizarIngresoAtomico.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    ventaRepository.findById.mockResolvedValue(
      new VentaEntity('venta-1', 'evento-1', 'Juan Perez', null, 2, null, 'admin-1', new Date()),
    );

    const resultado = await useCase.execute(
      { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO, personasIngresan: 1 },
      CONTEXTO,
    );

    expect(resultado.resultado).toBe(ResultadoEscaneo.VALIDO);
    expect(boletoRepository.actualizarIngresoAtomico).toHaveBeenCalledTimes(2);
  });

  it('lanza ConflictException si se agotan los reintentos por concurrencia', async () => {
    const boleto = crearBoleto();
    boletoRepository.findById.mockResolvedValue(boleto);
    boletoRepository.actualizarIngresoAtomico.mockResolvedValue(false);

    await expect(
      useCase.execute({ eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO }, CONTEXTO),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('responde FRAUDE si pierde la carrera contra una cancelacion (CAS fallido + estado terminal)', async () => {
    boletoRepository.findById
      .mockResolvedValueOnce(crearBoleto())
      .mockResolvedValue(crearBoleto({ estado: EstadoBoleto.CANCELADO }));
    boletoRepository.actualizarIngresoAtomico.mockResolvedValue(false);

    const resultado = await useCase.execute(
      { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO },
      CONTEXTO,
    );

    expect(resultado.resultado).toBe(ResultadoEscaneo.FRAUDE);
    expect(resultado.mensaje).toContain(EstadoBoleto.CANCELADO);
    expect(boletoRepository.actualizarIngresoAtomico).toHaveBeenCalledTimes(1);
    expect(escaneoRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ resultado: ResultadoEscaneo.FRAUDE, personasIngresadasEnEsteEscaneo: 0 }),
    );
    expect(escaneoRepository.create).not.toHaveBeenCalledWith(
      expect.objectContaining({ resultado: ResultadoEscaneo.YA_UTILIZADO }),
    );
    expect(bitacoraRepository.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'ESCANEO_FRAUDE' }),
    );
  });

  describe('evento del escaneo', () => {
    it('responde OTRO_EVENTO y no toca el boleto si pertenece a otro evento', async () => {
      boletoRepository.findById.mockResolvedValue(crearBoleto());
      eventoRepository.findById.mockResolvedValue(crearEvento(EstadoEvento.ACTIVO, 'evento-2'));

      const resultado = await useCase.execute(
        { eventoId: 'evento-2', uuid: 'boleto-1', token: TOKEN_PLANO, personasIngresan: 1 },
        CONTEXTO,
      );

      expect(resultado.resultado).toBe(ResultadoEscaneo.OTRO_EVENTO);
      expect(resultado.evento?.id).toBe('evento-2');
      expect(boletoRepository.actualizarIngresoAtomico).not.toHaveBeenCalled();
      expect(escaneoRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ boletoId: 'boleto-1', resultado: ResultadoEscaneo.OTRO_EVENTO }),
      );
      expect(bitacoraRepository.registrar).toHaveBeenCalledWith(
        expect.objectContaining({ accion: 'ESCANEO_OTROEVENTO' }),
      );
    });

    it('responde EVENTO_CERRADO y no toca el boleto si el evento esta cerrado', async () => {
      boletoRepository.findById.mockResolvedValue(crearBoleto());
      eventoRepository.findById.mockResolvedValue(crearEvento(EstadoEvento.CERRADO));

      const resultado = await useCase.execute(
        { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO, personasIngresan: 1 },
        CONTEXTO,
      );

      expect(resultado.resultado).toBe(ResultadoEscaneo.EVENTO_CERRADO);
      expect(boletoRepository.findById).not.toHaveBeenCalled();
      expect(boletoRepository.actualizarIngresoAtomico).not.toHaveBeenCalled();
      expect(bitacoraRepository.registrar).toHaveBeenCalledWith(
        expect.objectContaining({ accion: 'ESCANEO_EVENTOCERRADO' }),
      );
    });

    it('responde EVENTO_CERRADO si el evento no existe', async () => {
      eventoRepository.findById.mockResolvedValue(null);

      const resultado = await useCase.execute(
        { eventoId: 'no-existe', uuid: 'boleto-1', token: TOKEN_PLANO },
        { ...CONTEXTO, rol: RolNombre.ADMIN },
      );

      expect(resultado.resultado).toBe(ResultadoEscaneo.EVENTO_CERRADO);
      expect(boletoRepository.findById).not.toHaveBeenCalled();
    });

    it('lanza ForbiddenException si el escaneador no esta asignado al evento', async () => {
      boletoRepository.findById.mockResolvedValue(crearBoleto());
      eventoEscaneadorRepository.estaAsignado.mockResolvedValue(false);

      await expect(
        useCase.execute({ eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO }, CONTEXTO),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(eventoEscaneadorRepository.estaAsignado).toHaveBeenCalledWith(EVENTO_ID, 'escaneador-1');
      expect(boletoRepository.findById).not.toHaveBeenCalled();
      expect(boletoRepository.actualizarIngresoAtomico).not.toHaveBeenCalled();
    });

    it('un admin puede escanear sin estar asignado al evento', async () => {
      boletoRepository.findById.mockResolvedValue(crearBoleto());
      boletoRepository.actualizarIngresoAtomico.mockResolvedValue(true);
      eventoEscaneadorRepository.estaAsignado.mockResolvedValue(false);

      const resultado = await useCase.execute(
        { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO, personasIngresan: 1 },
        { ...CONTEXTO, rol: RolNombre.ADMIN },
      );

      expect(resultado.resultado).toBe(ResultadoEscaneo.VALIDO);
      expect(eventoEscaneadorRepository.estaAsignado).not.toHaveBeenCalled();
    });

    it('un escaneador asignado valida un boleto de su evento e incluye el nombre del evento', async () => {
      boletoRepository.findById.mockResolvedValue(crearBoleto());
      boletoRepository.actualizarIngresoAtomico.mockResolvedValue(true);

      const resultado = await useCase.execute(
        { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO, personasIngresan: 1 },
        CONTEXTO,
      );

      expect(resultado.resultado).toBe(ResultadoEscaneo.VALIDO);
      expect(resultado.evento).toEqual({ id: EVENTO_ID, nombre: 'Evento de prueba' });
    });

    // S0: el creador escanea en sus eventos sin asignacion (el de crearEvento() es de 'admin-1').
    it('un creador valida en su propio evento sin estar asignado', async () => {
      boletoRepository.findById.mockResolvedValue(crearBoleto());
      boletoRepository.actualizarIngresoAtomico.mockResolvedValue(true);

      const resultado = await useCase.execute(
        { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO, personasIngresan: 1 },
        { ...CONTEXTO, escaneadorId: 'admin-1', rol: RolNombre.CREADOR },
      );

      expect(resultado.resultado).toBe(ResultadoEscaneo.VALIDO);
      expect(eventoEscaneadorRepository.estaAsignado).not.toHaveBeenCalled();
    });

    it('un creador recibe 403 en el evento de otro aunque estuviera asignado, sin tocar el boleto', async () => {
      boletoRepository.findById.mockResolvedValue(crearBoleto());

      await expect(
        useCase.execute(
          { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO, personasIngresan: 1 },
          { ...CONTEXTO, escaneadorId: 'creador-b', rol: RolNombre.CREADOR },
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(boletoRepository.findById).not.toHaveBeenCalled();
      expect(boletoRepository.actualizarIngresoAtomico).not.toHaveBeenCalled();
      expect(escaneoRepository.create).not.toHaveBeenCalled();
    });

    it('un creador recibe 403 si el evento no existe', async () => {
      eventoRepository.findById.mockResolvedValue(null);

      await expect(
        useCase.execute(
          { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO, personasIngresan: 1 },
          { ...CONTEXTO, escaneadorId: 'admin-1', rol: RolNombre.CREADOR },
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });
  // P-03: el CAS y el INSERT del escaneo van en una sola transaccion; la bitacora, despues y
  // best-effort.
  describe('entrada atomica (TransaccionPort)', () => {
    beforeEach(() => {
      boletoRepository.findById.mockResolvedValue(crearBoleto());
      ventaRepository.findById.mockResolvedValue(
        new VentaEntity('venta-1', 'evento-1', 'Juan Perez', null, 2, null, 'admin-1', new Date()),
      );
    });

    it('el CAS y el INSERT del escaneo corren dentro de la misma transaccion', async () => {
      boletoRepository.actualizarIngresoAtomico.mockImplementation(async () => {
        llamadasEnTransaccion.push(`cas:${dentroDeTransaccion}`);
        return true;
      });
      escaneoRepository.create.mockImplementation(async () => {
        llamadasEnTransaccion.push(`escaneo:${dentroDeTransaccion}`);
        return {} as never;
      });
      bitacoraRepository.registrar.mockImplementation(async () => {
        llamadasEnTransaccion.push(`bitacora:${dentroDeTransaccion}`);
      });

      const resultado = await useCase.execute(
        { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO },
        CONTEXTO,
      );

      expect(resultado.resultado).toBe(ResultadoEscaneo.VALIDO);
      expect(transaccion.ejecutar).toHaveBeenCalledTimes(1);
      expect(llamadasEnTransaccion).toEqual(['cas:true', 'escaneo:true', 'bitacora:false']);
    });

    it('si falla el INSERT del escaneo, el error sale de la transaccion (rollback del CAS) y termina en 500', async () => {
      boletoRepository.actualizarIngresoAtomico.mockResolvedValue(true);
      const fallo = new Error('insert Escaneo fallido');
      escaneoRepository.create.mockRejectedValue(fallo);

      const error = await useCase
        .execute({ eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO }, CONTEXTO)
        .catch((e: unknown) => e);

      expect(error).toBe(fallo);
      // La transaccion recibio el rechazo: Prisma hace ROLLBACK y el ingreso no queda contado.
      await expect(transaccion.ejecutar.mock.results[0].value).rejects.toBe(fallo);
      expect(statusTrasFiltro(error)).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
      expect(bitacoraRepository.registrar).not.toHaveBeenCalled();
    });

    it('si falla la bitacora, la respuesta sigue siendo valida (el escaneo ya se guardo)', async () => {
      boletoRepository.actualizarIngresoAtomico.mockResolvedValue(true);
      bitacoraRepository.registrar.mockRejectedValue(new Error('bitacora caida'));
      const logError = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      const resultado = await useCase.execute(
        { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO },
        CONTEXTO,
      );

      expect(resultado.resultado).toBe(ResultadoEscaneo.VALIDO);
      expect(escaneoRepository.create).toHaveBeenCalledTimes(1);
      expect(logError).toHaveBeenCalled();
      logError.mockRestore();
    });
  });
});

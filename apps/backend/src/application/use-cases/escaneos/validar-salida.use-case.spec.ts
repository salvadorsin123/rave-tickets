import { ArgumentsHost, ConflictException, ForbiddenException, HttpStatus, Logger } from '@nestjs/common';
import { ValidarSalidaUseCase } from './validar-salida.use-case';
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
  VentaRepositoryPort,
} from '@application/ports/repositories.port';
import { TransaccionPort } from '@application/ports/transaccion.port';
import { HttpExceptionFilter } from '@presentation/filters/http-exception.filter';

const TOKEN_PLANO = 'token-de-prueba';
const TOKEN_HASH = TokenValidacion.hashear(TOKEN_PLANO);

interface BoletoOverrides {
  personasIngresadas?: number;
  estado?: EstadoBoleto;
  salidasRegistradas?: number;
}

function crearBoleto(overrides: BoletoOverrides = {}): BoletoEntity {
  return new BoletoEntity(
    'boleto-1',
    'RV-2026-0001',
    'venta-1',
    'evento-1',
    TOKEN_HASH,
    2,
    overrides.personasIngresadas ?? 1,
    overrides.estado ?? EstadoBoleto.PARCIALMENTE_UTILIZADO,
    null,
    new Date('2026-01-01T00:00:00Z'),
    new Date('2026-01-01T00:00:00Z'),
    overrides.salidasRegistradas ?? 0,
  );
}

const EVENTO_ID = 'evento-1';

function crearEvento(
  estado: EstadoEvento = EstadoEvento.ACTIVO,
  id: string = EVENTO_ID,
  reingreso: { permiteReingreso?: boolean; maxReingresos?: number | null } = {},
): EventoEntity {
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
    reingreso.permiteReingreso ?? true,
    reingreso.maxReingresos ?? null,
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

describe('ValidarSalidaUseCase', () => {
  let transaccion: jest.Mocked<TransaccionPort>;
  let boletoRepository: jest.Mocked<BoletoRepositoryPort>;
  let ventaRepository: jest.Mocked<VentaRepositoryPort>;
  let escaneoRepository: jest.Mocked<EscaneoRepositoryPort>;
  let bitacoraRepository: jest.Mocked<BitacoraRepositoryPort>;
  let eventoRepository: jest.Mocked<EventoRepositoryPort>;
  let eventoEscaneadorRepository: jest.Mocked<EventoEscaneadorRepositoryPort>;
  let useCase: ValidarSalidaUseCase;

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

    useCase = new ValidarSalidaUseCase(
      boletoRepository,
      ventaRepository,
      escaneoRepository,
      bitacoraRepository,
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
    expect(escaneoRepository.create).not.toHaveBeenCalled();
  });

  it('responde FRAUDE cuando el boleto esta en un estado terminal', async () => {
    boletoRepository.findById.mockResolvedValue(crearBoleto({ estado: EstadoBoleto.CANCELADO }));

    const resultado = await useCase.execute(
      { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO },
      CONTEXTO,
    );

    expect(resultado.resultado).toBe(ResultadoEscaneo.FRAUDE);
  });

  it('responde SIN_INGRESOS cuando nadie del boleto esta dentro', async () => {
    boletoRepository.findById.mockResolvedValue(
      crearBoleto({ personasIngresadas: 0, estado: EstadoBoleto.PENDIENTE }),
    );

    const resultado = await useCase.execute(
      { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO },
      CONTEXTO,
    );

    expect(resultado.resultado).toBe(ResultadoEscaneo.SIN_INGRESOS);
  });

  it('registra la salida de una persona y libera cupo', async () => {
    const boleto = crearBoleto({ personasIngresadas: 1 });
    boletoRepository.findById.mockResolvedValue(boleto);
    boletoRepository.actualizarIngresoAtomico.mockResolvedValue(true);
    ventaRepository.findById.mockResolvedValue(
      new VentaEntity('venta-1', 'evento-1', 'Juan Perez', null, 2, null, 'admin-1', new Date()),
    );

    const resultado = await useCase.execute(
      { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO, personasSalen: 1 },
      CONTEXTO,
    );

    expect(resultado.resultado).toBe(ResultadoEscaneo.SALIDA_VALIDA);
    expect(resultado.boleto?.personasIngresadas).toBe(0);
    expect(boletoRepository.actualizarIngresoAtomico).toHaveBeenCalledWith(
      'boleto-1',
      1,
      0,
      EstadoBoleto.PENDIENTE,
      { maxSalidas: null },
    );
  });

  it('reintenta el compare-and-swap si una escritura concurrente le gana la carrera', async () => {
    const boletoInicial = crearBoleto({ personasIngresadas: 2, estado: EstadoBoleto.UTILIZADO });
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
      { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO, personasSalen: 1 },
      CONTEXTO,
    );

    expect(resultado.resultado).toBe(ResultadoEscaneo.SALIDA_VALIDA);
    expect(boletoRepository.actualizarIngresoAtomico).toHaveBeenCalledTimes(2);
  });

  it('lanza ConflictException si se agotan los reintentos por concurrencia', async () => {
    const boleto = crearBoleto({ personasIngresadas: 1 });
    boletoRepository.findById.mockResolvedValue(boleto);
    boletoRepository.actualizarIngresoAtomico.mockResolvedValue(false);

    await expect(
      useCase.execute({ eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO }, CONTEXTO),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('responde FRAUDE si pierde la carrera contra una cancelacion (CAS fallido + estado terminal)', async () => {
    boletoRepository.findById
      .mockResolvedValueOnce(crearBoleto({ personasIngresadas: 1 }))
      .mockResolvedValue(crearBoleto({ personasIngresadas: 1, estado: EstadoBoleto.CANCELADO }));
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
      expect.objectContaining({ resultado: ResultadoEscaneo.SIN_INGRESOS }),
    );
    expect(bitacoraRepository.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'ESCANEO_SALIDA_FRAUDE' }),
    );
  });

  describe('evento del escaneo', () => {
    it('responde OTRO_EVENTO y no toca el boleto si pertenece a otro evento', async () => {
      boletoRepository.findById.mockResolvedValue(crearBoleto());
      eventoRepository.findById.mockResolvedValue(crearEvento(EstadoEvento.ACTIVO, 'evento-2'));

      const resultado = await useCase.execute(
        { eventoId: 'evento-2', uuid: 'boleto-1', token: TOKEN_PLANO, personasSalen: 1 },
        CONTEXTO,
      );

      expect(resultado.resultado).toBe(ResultadoEscaneo.OTRO_EVENTO);
      expect(resultado.evento?.id).toBe('evento-2');
      expect(boletoRepository.actualizarIngresoAtomico).not.toHaveBeenCalled();
      expect(escaneoRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ boletoId: 'boleto-1', resultado: ResultadoEscaneo.OTRO_EVENTO }),
      );
      expect(bitacoraRepository.registrar).toHaveBeenCalledWith(
        expect.objectContaining({ accion: 'ESCANEO_SALIDA_OTROEVENTO' }),
      );
    });

    it('responde EVENTO_CERRADO y no toca el boleto si el evento esta cerrado', async () => {
      boletoRepository.findById.mockResolvedValue(crearBoleto());
      eventoRepository.findById.mockResolvedValue(crearEvento(EstadoEvento.CERRADO));

      const resultado = await useCase.execute(
        { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO, personasSalen: 1 },
        CONTEXTO,
      );

      expect(resultado.resultado).toBe(ResultadoEscaneo.EVENTO_CERRADO);
      expect(boletoRepository.findById).not.toHaveBeenCalled();
      expect(boletoRepository.actualizarIngresoAtomico).not.toHaveBeenCalled();
      expect(bitacoraRepository.registrar).toHaveBeenCalledWith(
        expect.objectContaining({ accion: 'ESCANEO_SALIDA_EVENTOCERRADO' }),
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
        { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO, personasSalen: 1 },
        { ...CONTEXTO, rol: RolNombre.ADMIN },
      );

      expect(resultado.resultado).toBe(ResultadoEscaneo.SALIDA_VALIDA);
      expect(eventoEscaneadorRepository.estaAsignado).not.toHaveBeenCalled();
    });

    it('un escaneador asignado valida un boleto de su evento e incluye el nombre del evento', async () => {
      boletoRepository.findById.mockResolvedValue(crearBoleto());
      boletoRepository.actualizarIngresoAtomico.mockResolvedValue(true);

      const resultado = await useCase.execute(
        { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO, personasSalen: 1 },
        CONTEXTO,
      );

      expect(resultado.resultado).toBe(ResultadoEscaneo.SALIDA_VALIDA);
      expect(resultado.evento).toEqual({ id: EVENTO_ID, nombre: 'Evento de prueba' });
    });

    it('un creador recibe 403 al registrar salidas en el evento de otro (S0)', async () => {
      await expect(
        useCase.execute(
          { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO, personasSalen: 1 },
          { ...CONTEXTO, escaneadorId: 'creador-b', rol: RolNombre.CREADOR },
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(boletoRepository.actualizarIngresoAtomico).not.toHaveBeenCalled();
    });

    it('un creador registra salidas en su propio evento (S0)', async () => {
      boletoRepository.findById.mockResolvedValue(crearBoleto({ personasIngresadas: 1 }));
      boletoRepository.actualizarIngresoAtomico.mockResolvedValue(true);

      const resultado = await useCase.execute(
        { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO, personasSalen: 1 },
        { ...CONTEXTO, escaneadorId: 'admin-1', rol: RolNombre.CREADOR },
      );

      expect(resultado.resultado).toBe(ResultadoEscaneo.SALIDA_VALIDA);
    });
  });

  describe('control de reingreso (V-16)', () => {
    const DTO = { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO, personasSalen: 1 };

    it('rechaza la salida si el evento no permite reingreso, sin tocar el boleto', async () => {
      eventoRepository.findById.mockResolvedValue(
        crearEvento(EstadoEvento.ACTIVO, EVENTO_ID, { permiteReingreso: false }),
      );
      boletoRepository.findById.mockResolvedValue(crearBoleto({ personasIngresadas: 1 }));

      const resultado = await useCase.execute(DTO, CONTEXTO);

      expect(resultado.resultado).toBe(ResultadoEscaneo.REINGRESO_NO_PERMITIDO);
      expect(boletoRepository.actualizarIngresoAtomico).not.toHaveBeenCalled();
      expect(escaneoRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          boletoId: 'boleto-1',
          resultado: ResultadoEscaneo.REINGRESO_NO_PERMITIDO,
          personasIngresadasEnEsteEscaneo: 0,
        }),
      );
      expect(bitacoraRepository.registrar).toHaveBeenCalledWith(
        expect.objectContaining({ accion: 'ESCANEO_SALIDA_REINGRESONOPERMITIDO' }),
      );
    });

    it('con limite 1 deja pasar la primera salida y exige el limite en el CAS', async () => {
      eventoRepository.findById.mockResolvedValue(
        crearEvento(EstadoEvento.ACTIVO, EVENTO_ID, { maxReingresos: 1 }),
      );
      boletoRepository.findById.mockResolvedValue(
        crearBoleto({ personasIngresadas: 1, salidasRegistradas: 0 }),
      );
      boletoRepository.actualizarIngresoAtomico.mockResolvedValue(true);

      const resultado = await useCase.execute(DTO, CONTEXTO);

      expect(resultado.resultado).toBe(ResultadoEscaneo.SALIDA_VALIDA);
      expect(boletoRepository.actualizarIngresoAtomico).toHaveBeenCalledWith(
        'boleto-1',
        1,
        0,
        EstadoBoleto.PENDIENTE,
        { maxSalidas: 1 },
      );
    });

    it('con limite 1 rechaza la segunda salida del mismo boleto', async () => {
      eventoRepository.findById.mockResolvedValue(
        crearEvento(EstadoEvento.ACTIVO, EVENTO_ID, { maxReingresos: 1 }),
      );
      boletoRepository.findById.mockResolvedValue(
        crearBoleto({ personasIngresadas: 1, salidasRegistradas: 1 }),
      );

      const resultado = await useCase.execute(DTO, CONTEXTO);

      expect(resultado.resultado).toBe(ResultadoEscaneo.LIMITE_REINGRESOS);
      expect(boletoRepository.actualizarIngresoAtomico).not.toHaveBeenCalled();
      expect(escaneoRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ resultado: ResultadoEscaneo.LIMITE_REINGRESOS }),
      );
      expect(bitacoraRepository.registrar).toHaveBeenCalledWith(
        expect.objectContaining({ accion: 'ESCANEO_SALIDA_LIMITEREINGRESOS' }),
      );
    });

    it('si pierde el CAS porque otra salida alcanzo el limite, responde LIMITE_REINGRESOS', async () => {
      eventoRepository.findById.mockResolvedValue(
        crearEvento(EstadoEvento.ACTIVO, EVENTO_ID, { maxReingresos: 1 }),
      );
      // Leyo el boleto con 2 dentro y 0 salidas; al releer, otra salida ya gasto la unica permitida.
      boletoRepository.findById
        .mockResolvedValueOnce(crearBoleto({ personasIngresadas: 2, estado: EstadoBoleto.UTILIZADO }))
        .mockResolvedValue(crearBoleto({ personasIngresadas: 1, salidasRegistradas: 1 }));
      boletoRepository.actualizarIngresoAtomico.mockResolvedValue(false);

      const resultado = await useCase.execute(DTO, CONTEXTO);

      expect(resultado.resultado).toBe(ResultadoEscaneo.LIMITE_REINGRESOS);
      expect(boletoRepository.actualizarIngresoAtomico).toHaveBeenCalledTimes(1);
      expect(escaneoRepository.create).not.toHaveBeenCalledWith(
        expect.objectContaining({ resultado: ResultadoEscaneo.SIN_INGRESOS }),
      );
    });

    it('salidas simultaneas con limite 1 no exceden el limite (CAS simulado en memoria)', async () => {
      eventoRepository.findById.mockResolvedValue(
        crearEvento(EstadoEvento.ACTIVO, EVENTO_ID, { maxReingresos: 1 }),
      );
      // Fila simulada: el CAS solo aplica si personasIngresadas coincide y, con limite,
      // si salidasRegistradas < maxSalidas, igual que el where del repositorio.
      const fila = { personasIngresadas: 2, estado: EstadoBoleto.UTILIZADO, salidasRegistradas: 0 };
      boletoRepository.findById.mockImplementation(async () => crearBoleto({ ...fila }));
      boletoRepository.actualizarIngresoAtomico.mockImplementation(
        async (_id, esperadas, nuevas, nuevoEstado, salida) => {
          await Promise.resolve();
          if (fila.personasIngresadas !== esperadas) return false;
          if (salida && salida.maxSalidas !== null && fila.salidasRegistradas >= salida.maxSalidas)
            return false;
          fila.personasIngresadas = nuevas;
          fila.estado = nuevoEstado;
          if (salida) fila.salidasRegistradas += 1;
          return true;
        },
      );

      const resultados = await Promise.all(Array.from({ length: 5 }, () => useCase.execute(DTO, CONTEXTO)));

      const validas = resultados.filter((r) => r.resultado === ResultadoEscaneo.SALIDA_VALIDA);
      expect(validas).toHaveLength(1);
      expect(resultados.filter((r) => r.resultado === ResultadoEscaneo.LIMITE_REINGRESOS)).toHaveLength(4);
      expect(fila).toEqual({
        personasIngresadas: 1,
        estado: EstadoBoleto.PARCIALMENTE_UTILIZADO,
        salidasRegistradas: 1,
      });
    });

    it('sin limite registra la salida aunque el boleto ya tenga salidas previas', async () => {
      boletoRepository.findById.mockResolvedValue(
        crearBoleto({ personasIngresadas: 1, salidasRegistradas: 7 }),
      );
      boletoRepository.actualizarIngresoAtomico.mockResolvedValue(true);

      const resultado = await useCase.execute(DTO, CONTEXTO);

      expect(resultado.resultado).toBe(ResultadoEscaneo.SALIDA_VALIDA);
    });
  });
  // P-03: el CAS y el INSERT del escaneo van en una sola transaccion; la bitacora, despues y
  // best-effort.
  describe('salida atomica (TransaccionPort)', () => {
    beforeEach(() => {
      boletoRepository.findById.mockResolvedValue(crearBoleto({ personasIngresadas: 1 }));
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
        { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO, personasSalen: 1 },
        CONTEXTO,
      );

      expect(resultado.resultado).toBe(ResultadoEscaneo.SALIDA_VALIDA);
      expect(transaccion.ejecutar).toHaveBeenCalledTimes(1);
      expect(llamadasEnTransaccion).toEqual(['cas:true', 'escaneo:true', 'bitacora:false']);
    });

    it('si falla el INSERT del escaneo, el error sale de la transaccion (rollback del CAS) y termina en 500', async () => {
      boletoRepository.actualizarIngresoAtomico.mockResolvedValue(true);
      const fallo = new Error('insert Escaneo fallido');
      escaneoRepository.create.mockRejectedValue(fallo);

      const error = await useCase
        .execute({ eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO, personasSalen: 1 }, CONTEXTO)
        .catch((e: unknown) => e);

      expect(error).toBe(fallo);
      // La transaccion recibio el rechazo: Prisma hace ROLLBACK y el salida no queda contado.
      await expect(transaccion.ejecutar.mock.results[0].value).rejects.toBe(fallo);
      expect(statusTrasFiltro(error)).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
      expect(bitacoraRepository.registrar).not.toHaveBeenCalled();
    });

    it('si falla la bitacora, la respuesta sigue siendo valida (el escaneo ya se guardo)', async () => {
      boletoRepository.actualizarIngresoAtomico.mockResolvedValue(true);
      bitacoraRepository.registrar.mockRejectedValue(new Error('bitacora caida'));
      const logError = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      const resultado = await useCase.execute(
        { eventoId: EVENTO_ID, uuid: 'boleto-1', token: TOKEN_PLANO, personasSalen: 1 },
        CONTEXTO,
      );

      expect(resultado.resultado).toBe(ResultadoEscaneo.SALIDA_VALIDA);
      expect(escaneoRepository.create).toHaveBeenCalledTimes(1);
      expect(logError).toHaveBeenCalled();
      logError.mockRestore();
    });
  });
});

import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { RegistrarVentaUseCase } from './registrar-venta.use-case';
import { GenerarBoletoUseCase } from '@application/use-cases/boletos/generar-boleto.use-case';
import { EventoEntity } from '@domain/entities/evento.entity';
import { VentaEntity } from '@domain/entities/venta.entity';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { EstadoEvento } from '@domain/enums/estado-evento.enum';
import { EstadoBoleto } from '@domain/enums/estado-boleto.enum';
import { RolNombre } from '@domain/enums/rol.enum';
import { ReglaDeNegocioError } from '@domain/errors/regla-de-negocio.error';
import {
  BitacoraRepositoryPort,
  CrearVentaData,
  EventoRepositoryPort,
  VentaRepositoryPort,
} from '@application/ports/repositories.port';
import { TokenValidacion } from '@domain/value-objects/token-validacion.vo';
import { Dinero } from '@domain/value-objects/dinero.vo';

// IP real del cliente (req.ip); antes estas filas de bitacora quedaban con ipAddress null (V-29).
const IP = '203.0.113.7';

function crearEvento(
  estado: EstadoEvento = EstadoEvento.ACTIVO,
  precioBase: number | null = 500,
): EventoEntity {
  return new EventoEntity(
    'evento-1',
    'Rave de prueba',
    null,
    new Date('2026-12-31'),
    null,
    null,
    null,
    estado,
    precioBase,
    'admin-1',
    new Date(),
    new Date(),
  );
}

function crearBoleto(pdfUrl: string | null): BoletoEntity {
  return new BoletoEntity(
    'boleto-1',
    'RV2026-001',
    'venta-1',
    'evento-1',
    'hash',
    2,
    0,
    EstadoBoleto.PENDIENTE,
    pdfUrl,
    new Date(),
    new Date(),
  );
}

/** Simula la BD: devuelve una venta con exactamente los datos que el caso de uso mando guardar. */
function ventaGuardada(data: CrearVentaData): VentaEntity {
  return new VentaEntity(
    'venta-1',
    data.eventoId,
    data.nombreComprador,
    data.email,
    data.cantidadPersonas,
    data.montoTotal,
    data.registradoPorId,
    new Date(),
    data.precioUnitarioAplicado,
    Dinero.cero(),
    data.esCortesia,
    data.motivoCortesia,
  );
}

describe('RegistrarVentaUseCase', () => {
  let eventoRepository: jest.Mocked<EventoRepositoryPort>;
  let ventaRepository: jest.Mocked<VentaRepositoryPort>;
  let bitacoraRepository: jest.Mocked<BitacoraRepositoryPort>;
  let generarBoletoUseCase: { execute: jest.Mock };
  let useCase: RegistrarVentaUseCase;

  beforeEach(() => {
    eventoRepository = {
      findById: jest.fn(),
      findAll: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      cambiarEstado: jest.fn(),
    };
    ventaRepository = {
      findById: jest.fn(),
      findAll: jest.fn(),
      registrarConBoleto: jest.fn().mockImplementation(async (data: CrearVentaData) => ({
        venta: ventaGuardada(data),
        boleto: crearBoleto(null),
      })),
    };
    bitacoraRepository = { registrar: jest.fn().mockResolvedValue(undefined), findAll: jest.fn() };
    generarBoletoUseCase = {
      execute: jest.fn(async (_venta: VentaEntity, boleto: BoletoEntity) => boleto),
    };

    useCase = new RegistrarVentaUseCase(
      eventoRepository,
      ventaRepository,
      bitacoraRepository,
      generarBoletoUseCase as unknown as GenerarBoletoUseCase,
    );
  });

  function datosGuardados(): CrearVentaData {
    return ventaRepository.registrarConBoleto.mock.calls[0][0];
  }

  it('lanza NotFoundException si el evento no existe', async () => {
    eventoRepository.findById.mockResolvedValue(null);

    await expect(
      useCase.execute(
        { eventoId: 'no-existe', nombreComprador: 'Juan', cantidadPersonas: 1 },
        'admin-1',
        RolNombre.ADMIN,
        IP,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rechaza la venta si el evento esta cerrado', async () => {
    eventoRepository.findById.mockResolvedValue(crearEvento(EstadoEvento.CERRADO));

    await expect(
      useCase.execute(
        { eventoId: 'evento-1', nombreComprador: 'Juan', cantidadPersonas: 1 },
        'admin-1',
        RolNombre.ADMIN,
        IP,
      ),
    ).rejects.toThrow('No se pueden registrar ventas en un evento cerrado');
    expect(ventaRepository.registrarConBoleto).not.toHaveBeenCalled();
  });

  it('crea venta y boleto en una sola operacion transaccional y despues genera el PDF', async () => {
    eventoRepository.findById.mockResolvedValue(crearEvento());
    const boletoConPdf = crearBoleto('boletos/RV2026-001.pdf');
    generarBoletoUseCase.execute.mockResolvedValue(boletoConPdf);

    const resultado = await useCase.execute(
      { eventoId: 'evento-1', nombreComprador: 'Juan Perez', cantidadPersonas: 2 },
      'admin-1',
      RolNombre.ADMIN,
      IP,
    );

    expect(resultado.boleto).toBe(boletoConPdf);
    expect(resultado.pdfPendiente).toBe(false);
    expect(ventaRepository.registrarConBoleto).toHaveBeenCalledTimes(1);
    const [datosVenta, tokenHash] = ventaRepository.registrarConBoleto.mock.calls[0];
    expect(datosVenta).toEqual({
      eventoId: 'evento-1',
      nombreComprador: 'Juan Perez',
      email: null,
      cantidadPersonas: 2,
      montoTotal: Dinero.desdeDecimal(1000),
      precioUnitarioAplicado: Dinero.desdeDecimal(500),
      esCortesia: false,
      motivoCortesia: null,
      registradoPorId: 'admin-1',
    });
    // El PDF lleva el token en claro cuyo hash quedo guardado en el boleto.
    const [ventaPdf, boletoPdf, tokenPlano] = generarBoletoUseCase.execute.mock.calls[0];
    expect(ventaPdf).toBe(resultado.venta);
    expect(boletoPdf.id).toBe('boleto-1');
    expect(TokenValidacion.hashear(tokenPlano)).toBe(tokenHash);
    expect(ventaRepository.registrarConBoleto.mock.invocationCallOrder[0]).toBeLessThan(
      generarBoletoUseCase.execute.mock.invocationCallOrder[0],
    );
  });

  it('si falla el PDF, conserva la venta y devuelve el boleto con pdfPendiente (V-22)', async () => {
    eventoRepository.findById.mockResolvedValue(crearEvento());
    const venta = new VentaEntity(
      'venta-1',
      'evento-1',
      'Juan Perez',
      null,
      2,
      Dinero.desdeDecimal(500),
      'admin-1',
      new Date(),
    );
    const boletoCreado = crearBoleto(null);
    ventaRepository.registrarConBoleto.mockResolvedValue({ venta, boleto: boletoCreado });
    generarBoletoUseCase.execute.mockRejectedValue(new Error('The specified bucket does not exist'));

    const resultado = await useCase.execute(
      { eventoId: 'evento-1', nombreComprador: 'Juan Perez', cantidadPersonas: 2 },
      'admin-1',
      RolNombre.ADMIN,
      IP,
    );

    // Sin excepcion: el controlador responde 201 y el admin no reintenta (no duplica la venta).
    expect(resultado).toEqual({ venta, boleto: boletoCreado, pdfPendiente: true });
    expect(resultado.boleto.pdfUrl).toBeNull();
    expect(ventaRepository.registrarConBoleto).toHaveBeenCalledTimes(1);
    expect(bitacoraRepository.registrar).toHaveBeenCalledWith({
      usuarioId: 'admin-1',
      accion: 'BOLETO_PDF_FALLIDO',
      entidadAfectada: 'Boleto',
      entidadId: 'boleto-1',
      detalles: 'Folio RV2026-001. The specified bucket does not exist',
      ipAddress: IP,
    });
  });

  it('si falla el PDF y tambien la bitacora, igual responde con la venta', async () => {
    eventoRepository.findById.mockResolvedValue(crearEvento());
    const venta = new VentaEntity(
      'venta-1',
      'evento-1',
      'Juan Perez',
      null,
      2,
      Dinero.desdeDecimal(500),
      'admin-1',
      new Date(),
    );
    ventaRepository.registrarConBoleto.mockResolvedValue({ venta, boleto: crearBoleto(null) });
    generarBoletoUseCase.execute.mockRejectedValue(new Error('storage caido'));
    bitacoraRepository.registrar.mockRejectedValue(new Error('bd caida'));

    await expect(
      useCase.execute(
        { eventoId: 'evento-1', nombreComprador: 'Juan', cantidadPersonas: 2 },
        'admin-1',
        RolNombre.ADMIN,
        IP,
      ),
    ).resolves.toMatchObject({ pdfPendiente: true });
  });

  it('si la transaccion venta+boleto falla, propaga el error y no genera PDF', async () => {
    eventoRepository.findById.mockResolvedValue(crearEvento());
    ventaRepository.registrarConBoleto.mockRejectedValue(new Error('folio duplicado'));

    await expect(
      useCase.execute(
        { eventoId: 'evento-1', nombreComprador: 'Juan', cantidadPersonas: 1 },
        'admin-1',
        RolNombre.ADMIN,
        IP,
      ),
    ).rejects.toThrow('folio duplicado');
    expect(generarBoletoUseCase.execute).not.toHaveBeenCalled();
  });

  describe('precio calculado en el servidor (V-10)', () => {
    it('calcula montoTotal = precioBase x personas con el precio vigente del evento (5 x 500 = 2500)', async () => {
      eventoRepository.findById.mockResolvedValue(crearEvento(EstadoEvento.ACTIVO, 500));

      const { venta } = await useCase.execute(
        { eventoId: 'evento-1', nombreComprador: 'Juan', cantidadPersonas: 5 },
        'admin-1',
        RolNombre.ADMIN,
        IP,
      );

      expect(datosGuardados()).toMatchObject({
        montoTotal: Dinero.desdeDecimal(2500),
        precioUnitarioAplicado: Dinero.desdeDecimal(500),
      });
      expect(venta.montoTotal).toEqual(Dinero.desdeDecimal(2500));
      expect(bitacoraRepository.registrar).not.toHaveBeenCalled();
    });

    it('ignora cualquier monto que se cuele en el dto (el ValidationPipe ya lo rechaza con 400)', async () => {
      eventoRepository.findById.mockResolvedValue(crearEvento(EstadoEvento.ACTIVO, 500));
      const dtoConMonto = {
        eventoId: 'evento-1',
        nombreComprador: 'Juan',
        cantidadPersonas: 5,
        montoTotal: 0.01,
      };

      await useCase.execute(dtoConMonto, 'admin-1', RolNombre.ADMIN, IP);

      expect(datosGuardados().montoTotal).toEqual(Dinero.desdeDecimal(2500));
    });

    it('calcula en centavos enteros, sin errores de coma flotante (3 x 19.99 = 59.97)', async () => {
      eventoRepository.findById.mockResolvedValue(crearEvento(EstadoEvento.ACTIVO, 19.99));

      await useCase.execute(
        { eventoId: 'evento-1', nombreComprador: 'Juan', cantidadPersonas: 3 },
        'admin-1',
        RolNombre.ADMIN,
        IP,
      );

      // En float, 19.99 * 3 = 59.970000000000006.
      expect(datosGuardados().montoTotal.centavos).toBe(5997);
      expect(datosGuardados().montoTotal.aDecimal()).toBe('59.97');
    });

    it('rechaza con ReglaDeNegocioError (409) un total que no cabe en Decimal(10,2)', async () => {
      eventoRepository.findById.mockResolvedValue(crearEvento(EstadoEvento.ACTIVO, 99999999.99));

      await expect(
        useCase.execute(
          { eventoId: 'evento-1', nombreComprador: 'Juan', cantidadPersonas: 2 },
          'admin-1',
          RolNombre.ADMIN,
          IP,
        ),
      ).rejects.toBeInstanceOf(ReglaDeNegocioError);
      expect(ventaRepository.registrarConBoleto).not.toHaveBeenCalled();
    });

    it('bloquea con ReglaDeNegocioError (409) la venta ordinaria si el evento no tiene precio', async () => {
      eventoRepository.findById.mockResolvedValue(crearEvento(EstadoEvento.ACTIVO, null));

      await expect(
        useCase.execute(
          { eventoId: 'evento-1', nombreComprador: 'Juan', cantidadPersonas: 1 },
          'admin-1',
          RolNombre.ADMIN,
          IP,
        ),
      ).rejects.toThrow(
        new ReglaDeNegocioError('El evento no tiene precio definido: solo se pueden emitir cortesias'),
      );
      expect(ventaRepository.registrarConBoleto).not.toHaveBeenCalled();
    });
  });

  describe('cortesias', () => {
    const cortesia = {
      eventoId: 'evento-1',
      nombreComprador: 'Ana Prensa',
      cantidadPersonas: 2,
      esCortesia: true,
      motivoCortesia: 'Prensa',
    };

    it('emite la cortesia con monto 0, guarda el snapshot y la registra en bitacora', async () => {
      eventoRepository.findById.mockResolvedValue(crearEvento(EstadoEvento.ACTIVO, 500));

      const { venta } = await useCase.execute(cortesia, 'admin-1', RolNombre.ADMIN, IP);

      expect(datosGuardados()).toMatchObject({
        montoTotal: Dinero.desdeDecimal(0),
        precioUnitarioAplicado: Dinero.desdeDecimal(500),
        esCortesia: true,
        motivoCortesia: 'Prensa',
        registradoPorId: 'admin-1',
      });
      expect(venta.montoTotal).toEqual(Dinero.desdeDecimal(0));
      expect(bitacoraRepository.registrar).toHaveBeenCalledWith({
        usuarioId: 'admin-1',
        accion: 'VENTA_CORTESIA',
        entidadAfectada: 'Venta',
        entidadId: 'venta-1',
        detalles: 'Folio RV2026-001. Motivo: Prensa',
        ipAddress: IP,
      });
    });

    it('si la bitacora de la cortesia falla, la venta ya confirmada igual responde (sin 500)', async () => {
      eventoRepository.findById.mockResolvedValue(crearEvento(EstadoEvento.ACTIVO, 500));
      bitacoraRepository.registrar.mockRejectedValue(new Error('bd caida'));

      await expect(useCase.execute(cortesia, 'admin-1', RolNombre.ADMIN, IP)).resolves.toMatchObject({
        pdfPendiente: false,
      });
      expect(datosGuardados()).toMatchObject({ esCortesia: true, motivoCortesia: 'Prensa' });
    });

    it('permite la cortesia en un evento sin precio', async () => {
      eventoRepository.findById.mockResolvedValue(crearEvento(EstadoEvento.ACTIVO, null));

      await useCase.execute(cortesia, 'admin-1', RolNombre.SUPER_ADMIN, IP);

      expect(datosGuardados()).toMatchObject({
        montoTotal: Dinero.desdeDecimal(0),
        precioUnitarioAplicado: null,
        esCortesia: true,
      });
      expect(bitacoraRepository.registrar).toHaveBeenCalledTimes(1);
    });

    it('un escaneador no puede emitir cortesias', async () => {
      eventoRepository.findById.mockResolvedValue(crearEvento());

      await expect(useCase.execute(cortesia, 'esc-1', RolNombre.ESCANEADOR, IP)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(ventaRepository.registrarConBoleto).not.toHaveBeenCalled();
    });

    it('una venta ordinaria con precio 0 tambien queda en bitacora', async () => {
      eventoRepository.findById.mockResolvedValue(crearEvento(EstadoEvento.ACTIVO, 0));

      await useCase.execute(
        { eventoId: 'evento-1', nombreComprador: 'Juan', cantidadPersonas: 3 },
        'admin-1',
        RolNombre.ADMIN,
        IP,
      );

      expect(datosGuardados()).toMatchObject({
        montoTotal: Dinero.desdeDecimal(0),
        precioUnitarioAplicado: Dinero.desdeDecimal(0),
        esCortesia: false,
      });
      expect(bitacoraRepository.registrar).toHaveBeenCalledWith(
        expect.objectContaining({ accion: 'VENTA_MONTO_CERO', entidadId: 'venta-1', ipAddress: IP }),
      );
    });
  });

  // S0: taquilla del creador, solo en sus eventos (el de crearEvento() es de 'admin-1').
  describe('propiedad del evento', () => {
    const dto = { eventoId: 'evento-1', nombreComprador: 'Juan', cantidadPersonas: 1 };
    const cortesia = { ...dto, esCortesia: true, motivoCortesia: 'Staff' };

    it('un creador vende en su propio evento', async () => {
      eventoRepository.findById.mockResolvedValue(crearEvento());

      await useCase.execute(dto, 'admin-1', RolNombre.CREADOR, IP);

      expect(datosGuardados()).toMatchObject({
        registradoPorId: 'admin-1',
        montoTotal: Dinero.desdeDecimal(500),
      });
    });

    it('un creador emite cortesias de su propio evento', async () => {
      eventoRepository.findById.mockResolvedValue(crearEvento());

      await useCase.execute(cortesia, 'admin-1', RolNombre.CREADOR, IP);

      expect(datosGuardados()).toMatchObject({ esCortesia: true, montoTotal: Dinero.desdeDecimal(0) });
    });

    it.each([
      ['una venta', dto],
      ['una cortesia', cortesia],
    ])(
      'un creador recibe 403 al registrar %s en el evento de otro y no se guarda nada',
      async (_caso, datos) => {
        eventoRepository.findById.mockResolvedValue(crearEvento());

        await expect(useCase.execute(datos, 'creador-b', RolNombre.CREADOR, IP)).rejects.toBeInstanceOf(
          ForbiddenException,
        );
        expect(ventaRepository.registrarConBoleto).not.toHaveBeenCalled();
        expect(bitacoraRepository.registrar).not.toHaveBeenCalled();
      },
    );

    it('un admin vende en el evento de cualquiera', async () => {
      eventoRepository.findById.mockResolvedValue(crearEvento());

      await useCase.execute(dto, 'otro-admin', RolNombre.ADMIN, IP);

      expect(ventaRepository.registrarConBoleto).toHaveBeenCalledTimes(1);
    });
  });
});

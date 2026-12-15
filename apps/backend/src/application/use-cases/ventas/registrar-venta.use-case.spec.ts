import { NotFoundException } from '@nestjs/common';
import { RegistrarVentaUseCase } from './registrar-venta.use-case';
import { GenerarBoletoUseCase } from '@application/use-cases/boletos/generar-boleto.use-case';
import { EventoEntity } from '@domain/entities/evento.entity';
import { VentaEntity } from '@domain/entities/venta.entity';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { EstadoEvento } from '@domain/enums/estado-evento.enum';
import { EstadoBoleto } from '@domain/enums/estado-boleto.enum';
import { EventoRepositoryPort, VentaRepositoryPort } from '@application/ports/repositories.port';
import { TokenValidacion } from '@domain/value-objects/token-validacion.vo';

function crearEvento(estado: EstadoEvento = EstadoEvento.ACTIVO): EventoEntity {
  return new EventoEntity(
    'evento-1',
    'Rave de prueba',
    null,
    new Date('2026-12-31'),
    null,
    null,
    null,
    estado,
    null,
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

describe('RegistrarVentaUseCase', () => {
  let eventoRepository: jest.Mocked<EventoRepositoryPort>;
  let ventaRepository: jest.Mocked<VentaRepositoryPort>;
  let generarBoletoUseCase: { execute: jest.Mock };
  let useCase: RegistrarVentaUseCase;

  beforeEach(() => {
    eventoRepository = { findById: jest.fn(), findAll: jest.fn(), create: jest.fn(), update: jest.fn() };
    ventaRepository = {
      findById: jest.fn(),
      findAll: jest.fn(),
      registrarConBoleto: jest.fn(),
    };
    generarBoletoUseCase = { execute: jest.fn() };

    useCase = new RegistrarVentaUseCase(
      eventoRepository,
      ventaRepository,
      generarBoletoUseCase as unknown as GenerarBoletoUseCase,
    );
  });

  it('lanza NotFoundException si el evento no existe', async () => {
    eventoRepository.findById.mockResolvedValue(null);

    await expect(
      useCase.execute({ eventoId: 'no-existe', nombreComprador: 'Juan', cantidadPersonas: 1 }, 'admin-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rechaza la venta si el evento esta cerrado', async () => {
    eventoRepository.findById.mockResolvedValue(crearEvento(EstadoEvento.CERRADO));

    await expect(
      useCase.execute({ eventoId: 'evento-1', nombreComprador: 'Juan', cantidadPersonas: 1 }, 'admin-1'),
    ).rejects.toThrow('No se pueden registrar ventas en un evento cerrado');
    expect(ventaRepository.registrarConBoleto).not.toHaveBeenCalled();
  });

  it('crea venta y boleto en una sola operacion transaccional y despues genera el PDF', async () => {
    eventoRepository.findById.mockResolvedValue(crearEvento());
    const venta = new VentaEntity('venta-1', 'evento-1', 'Juan Perez', null, 2, 500, 'admin-1', new Date());
    const boletoCreado = crearBoleto(null);
    const boletoConPdf = crearBoleto('boletos/RV2026-001.pdf');
    ventaRepository.registrarConBoleto.mockResolvedValue({ venta, boleto: boletoCreado });
    generarBoletoUseCase.execute.mockResolvedValue(boletoConPdf);

    const resultado = await useCase.execute(
      { eventoId: 'evento-1', nombreComprador: 'Juan Perez', cantidadPersonas: 2, montoTotal: 500 },
      'admin-1',
    );

    expect(resultado).toEqual({ venta, boleto: boletoConPdf });
    expect(ventaRepository.registrarConBoleto).toHaveBeenCalledTimes(1);
    const [datosVenta, tokenHash] = ventaRepository.registrarConBoleto.mock.calls[0];
    expect(datosVenta).toEqual({
      eventoId: 'evento-1',
      nombreComprador: 'Juan Perez',
      email: null,
      cantidadPersonas: 2,
      montoTotal: 500,
      registradoPorId: 'admin-1',
    });
    // El PDF lleva el token en claro cuyo hash quedo guardado en el boleto.
    const [ventaPdf, boletoPdf, tokenPlano] = generarBoletoUseCase.execute.mock.calls[0];
    expect(ventaPdf).toBe(venta);
    expect(boletoPdf).toBe(boletoCreado);
    expect(TokenValidacion.hashear(tokenPlano)).toBe(tokenHash);
    expect(ventaRepository.registrarConBoleto.mock.invocationCallOrder[0]).toBeLessThan(
      generarBoletoUseCase.execute.mock.invocationCallOrder[0],
    );
  });

  it('si la transaccion venta+boleto falla, propaga el error y no genera PDF', async () => {
    eventoRepository.findById.mockResolvedValue(crearEvento());
    ventaRepository.registrarConBoleto.mockRejectedValue(new Error('folio duplicado'));

    await expect(
      useCase.execute({ eventoId: 'evento-1', nombreComprador: 'Juan', cantidadPersonas: 1 }, 'admin-1'),
    ).rejects.toThrow('folio duplicado');
    expect(generarBoletoUseCase.execute).not.toHaveBeenCalled();
  });
});

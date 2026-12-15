import { ConflictException } from '@nestjs/common';
import { CancelarBoletoUseCase } from './cancelar-boleto.use-case';
import { ReembolsarBoletoUseCase } from './reembolsar-boleto.use-case';
import { BloquearFraudeBoletoUseCase } from './bloquear-fraude-boleto.use-case';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { EstadoBoleto } from '@domain/enums/estado-boleto.enum';
import { ReglaDeNegocioError } from '@domain/errors/regla-de-negocio.error';
import { BitacoraRepositoryPort, BoletoRepositoryPort } from '@application/ports/repositories.port';

// Cancelar, reembolsar y bloquear comparten el mismo riesgo: leen el boleto y escriben despues.
// Si un escaneo cae en medio, la escritura no debe deshacer el ingreso ni aplicarse a ciegas.
function crearBoleto(estado: EstadoBoleto = EstadoBoleto.PARCIALMENTE_UTILIZADO): BoletoEntity {
  return new BoletoEntity(
    'boleto-1',
    'RV2026-001',
    'venta-1',
    'evento-1',
    'hash',
    2,
    1,
    estado,
    null,
    new Date(),
    new Date(),
  );
}

type Ejecutar = (
  boletoRepository: BoletoRepositoryPort,
  bitacora: BitacoraRepositoryPort,
) => Promise<unknown>;

const CASOS: [string, EstadoBoleto, Ejecutar][] = [
  [
    'CancelarBoletoUseCase',
    EstadoBoleto.CANCELADO,
    (b, l) => new CancelarBoletoUseCase(b, l).execute('boleto-1', 'admin-1', '203.0.113.7'),
  ],
  [
    'ReembolsarBoletoUseCase',
    EstadoBoleto.REEMBOLSADO,
    (b, l) => new ReembolsarBoletoUseCase(b, l).execute('boleto-1', 'admin-1', '203.0.113.7'),
  ],
  [
    'BloquearFraudeBoletoUseCase',
    EstadoBoleto.BLOQUEADO_POR_FRAUDE,
    (b, l) => new BloquearFraudeBoletoUseCase(b, l).execute('boleto-1', 'admin-1', 'motivo', '203.0.113.7'),
  ],
];

describe.each(CASOS)('%s (concurrencia con escaneos)', (_nombre, estadoNuevo, ejecutar) => {
  let boletoRepository: jest.Mocked<BoletoRepositoryPort>;
  let bitacoraRepository: jest.Mocked<BitacoraRepositoryPort>;

  beforeEach(() => {
    boletoRepository = {
      findById: jest.fn().mockResolvedValue(crearBoleto()),
      findByVentaId: jest.fn(),
      findAll: jest.fn(),
      create: jest.fn(),
      asignarPdfUrl: jest.fn(),
      rotarToken: jest.fn(),
      cambiarEstadoAtomico: jest.fn(),
      actualizarIngresoAtomico: jest.fn(),
    };
    bitacoraRepository = { registrar: jest.fn(), findAll: jest.fn() };
  });

  it('cambia el estado solo si estado e ingresadas siguen como se leyeron, sin reescribir ingresadas', async () => {
    boletoRepository.cambiarEstadoAtomico.mockResolvedValue(true);

    await ejecutar(boletoRepository, bitacoraRepository);

    expect(boletoRepository.cambiarEstadoAtomico).toHaveBeenCalledWith(
      'boleto-1',
      EstadoBoleto.PARCIALMENTE_UTILIZADO,
      1,
      estadoNuevo,
    );
    expect(boletoRepository.actualizarIngresoAtomico).not.toHaveBeenCalled();
    expect(bitacoraRepository.registrar).toHaveBeenCalledTimes(1);
  });

  // Antes quedaba ipAddress: null y no se podia atribuir la accion (V-17).
  it('registra en bitacora la IP real del cliente', async () => {
    boletoRepository.cambiarEstadoAtomico.mockResolvedValue(true);

    await ejecutar(boletoRepository, bitacoraRepository);

    expect(bitacoraRepository.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ usuarioId: 'admin-1', ipAddress: '203.0.113.7' }),
    );
  });

  it('responde 409 y no registra en bitacora si un escaneo cambio el boleto entre la lectura y la escritura', async () => {
    boletoRepository.cambiarEstadoAtomico.mockResolvedValue(false);

    await expect(ejecutar(boletoRepository, bitacoraRepository)).rejects.toBeInstanceOf(ConflictException);
    expect(bitacoraRepository.registrar).not.toHaveBeenCalled();
  });

  // V-24: ninguna de las tres acciones puede sobrescribir un estado terminal (antes, bloquear
  // convertia un Cancelado o Reembolsado en BloqueadoPorFraude).
  it.each([EstadoBoleto.CANCELADO, EstadoBoleto.REEMBOLSADO, EstadoBoleto.BLOQUEADO_POR_FRAUDE])(
    'rechaza con ReglaDeNegocioError (409) un boleto %s y no cambia su estado',
    async (estadoTerminal) => {
      const boleto = crearBoleto(estadoTerminal);
      boletoRepository.findById.mockResolvedValue(boleto);
      boletoRepository.cambiarEstadoAtomico.mockResolvedValue(true);

      await expect(ejecutar(boletoRepository, bitacoraRepository)).rejects.toBeInstanceOf(
        ReglaDeNegocioError,
      );
      expect(boleto.estado).toBe(estadoTerminal);
      expect(boletoRepository.cambiarEstadoAtomico).not.toHaveBeenCalled();
      expect(bitacoraRepository.registrar).not.toHaveBeenCalled();
    },
  );
});

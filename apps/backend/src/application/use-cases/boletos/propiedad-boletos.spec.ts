import { ForbiddenException } from '@nestjs/common';
import { ConsultarBoletosUseCase } from './consultar-boletos.use-case';
import { ObtenerPdfBoletoUseCase } from './obtener-pdf-boleto.use-case';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { EventoEntity } from '@domain/entities/evento.entity';
import { VentaEntity } from '@domain/entities/venta.entity';
import { EstadoBoleto } from '@domain/enums/estado-boleto.enum';
import { EstadoEvento } from '@domain/enums/estado-evento.enum';
import { RolNombre } from '@domain/enums/rol.enum';
import {
  BoletoRepositoryPort,
  EventoRepositoryPort,
  VentaRepositoryPort,
} from '@application/ports/repositories.port';
import { StorageServicePort } from '@application/ports/infrastructure.port';
import { Dinero } from '@domain/value-objects/dinero.vo';

const CREADOR_A = { sub: 'creador-a', rol: RolNombre.CREADOR };
const ADMIN = { sub: 'admin-1', rol: RolNombre.ADMIN };

function eventoDe(creadoPorId: string): EventoEntity {
  return new EventoEntity(
    'evento-1',
    'Rave',
    null,
    new Date(),
    null,
    null,
    null,
    EstadoEvento.ACTIVO,
    500,
    creadoPorId,
    new Date(),
    new Date(),
  );
}

// S0: el creador consulta los boletos de sus eventos y descarga solo los que vendio el.
describe('Boletos con propiedad del evento', () => {
  const boleto = new BoletoEntity(
    'boleto-1',
    'RV2026-001',
    'venta-1',
    'evento-1',
    'hash',
    2,
    0,
    EstadoBoleto.PENDIENTE,
    'boletos/RV2026-001.pdf',
    new Date(),
    new Date(),
  );
  let boletoRepository: jest.Mocked<BoletoRepositoryPort>;
  let eventoRepository: jest.Mocked<EventoRepositoryPort>;
  let storage: jest.Mocked<StorageServicePort>;

  beforeEach(() => {
    boletoRepository = {
      findById: jest.fn().mockResolvedValue(boleto),
      findByVentaId: jest.fn(),
      findAll: jest.fn().mockResolvedValue([]),
      asignarPdfUrl: jest.fn(),
      rotarToken: jest.fn(),
      cambiarEstadoAtomico: jest.fn(),
      actualizarIngresoAtomico: jest.fn(),
    };
    eventoRepository = {
      findById: jest.fn().mockResolvedValue(eventoDe('creador-a')),
      findAll: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      cambiarEstado: jest.fn(),
    };
    storage = { guardarArchivo: jest.fn(), obtenerArchivo: jest.fn().mockResolvedValue(Buffer.from('%PDF')) };
  });

  describe('ConsultarBoletosUseCase', () => {
    it('el listado del creador se limita a sus eventos', async () => {
      await new ConsultarBoletosUseCase(boletoRepository).execute({ busqueda: 'RV' }, CREADOR_A);

      expect(boletoRepository.findAll).toHaveBeenCalledWith({
        busqueda: 'RV',
        eventoCreadoPorId: 'creador-a',
      });
    });

    it('el admin lista todos', async () => {
      await new ConsultarBoletosUseCase(boletoRepository).execute({}, ADMIN);

      expect(boletoRepository.findAll).toHaveBeenCalledWith({ eventoCreadoPorId: undefined });
    });
  });

  describe('ObtenerPdfBoletoUseCase', () => {
    let ventaRepository: jest.Mocked<VentaRepositoryPort>;
    const vendidaPor = (registradoPorId: string) =>
      new VentaEntity(
        'venta-1',
        'evento-1',
        'Juan',
        null,
        2,
        Dinero.desdeDecimal(1000),
        registradoPorId,
        new Date(),
      );
    const crear = () =>
      new ObtenerPdfBoletoUseCase(boletoRepository, storage, eventoRepository, ventaRepository);

    beforeEach(() => {
      ventaRepository = {
        findById: jest.fn().mockResolvedValue(vendidaPor('creador-a')),
        findAll: jest.fn(),
        registrarConBoleto: jest.fn(),
      };
    });

    it('el creador descarga el PDF de un boleto que vendio el en su evento', async () => {
      await expect(crear().execute('boleto-1', CREADOR_A)).resolves.toMatchObject({
        nombreArchivo: 'RV2026-001.pdf',
      });
      expect(ventaRepository.findById).toHaveBeenCalledWith('venta-1');
    });

    it('el creador recibe 403 en un boleto de su evento que vendio un admin, sin leer el storage', async () => {
      ventaRepository.findById.mockResolvedValue(vendidaPor('admin-1'));

      await expect(crear().execute('boleto-1', CREADOR_A)).rejects.toBeInstanceOf(ForbiddenException);
      expect(storage.obtenerArchivo).not.toHaveBeenCalled();
    });

    it('el creador recibe 403 en un boleto de otro evento aunque la venta la hubiera registrado el', async () => {
      eventoRepository.findById.mockResolvedValue(eventoDe('creador-b'));

      await expect(crear().execute('boleto-1', CREADOR_A)).rejects.toBeInstanceOf(ForbiddenException);
      expect(storage.obtenerArchivo).not.toHaveBeenCalled();
    });

    it('el admin descarga cualquiera, la haya vendido quien la haya vendido', async () => {
      eventoRepository.findById.mockResolvedValue(eventoDe('creador-b'));
      ventaRepository.findById.mockResolvedValue(vendidaPor('creador-b'));

      await crear().execute('boleto-1', ADMIN);

      expect(storage.obtenerArchivo).toHaveBeenCalledWith('boletos/RV2026-001.pdf');
      expect(ventaRepository.findById).not.toHaveBeenCalled();
    });
  });
});

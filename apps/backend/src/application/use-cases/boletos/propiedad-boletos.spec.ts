import { ForbiddenException } from '@nestjs/common';
import { ConsultarBoletosUseCase } from './consultar-boletos.use-case';
import { ObtenerPdfBoletoUseCase } from './obtener-pdf-boleto.use-case';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { EventoEntity } from '@domain/entities/evento.entity';
import { EstadoBoleto } from '@domain/enums/estado-boleto.enum';
import { EstadoEvento } from '@domain/enums/estado-evento.enum';
import { RolNombre } from '@domain/enums/rol.enum';
import { BoletoRepositoryPort, EventoRepositoryPort } from '@application/ports/repositories.port';
import { StorageServicePort } from '@application/ports/infrastructure.port';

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

// S0: el creador solo consulta y descarga boletos de sus eventos.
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
      create: jest.fn(),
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
    it('el creador descarga el PDF de un boleto de su evento', async () => {
      const useCase = new ObtenerPdfBoletoUseCase(boletoRepository, storage, eventoRepository);

      await expect(useCase.execute('boleto-1', CREADOR_A)).resolves.toMatchObject({
        nombreArchivo: 'RV2026-001.pdf',
      });
    });

    it('el creador recibe 403 en un boleto ajeno sin leer el storage', async () => {
      eventoRepository.findById.mockResolvedValue(eventoDe('creador-b'));
      const useCase = new ObtenerPdfBoletoUseCase(boletoRepository, storage, eventoRepository);

      await expect(useCase.execute('boleto-1', CREADOR_A)).rejects.toBeInstanceOf(ForbiddenException);
      expect(storage.obtenerArchivo).not.toHaveBeenCalled();
    });

    it('el admin descarga cualquiera', async () => {
      eventoRepository.findById.mockResolvedValue(eventoDe('creador-b'));
      const useCase = new ObtenerPdfBoletoUseCase(boletoRepository, storage, eventoRepository);

      await useCase.execute('boleto-1', ADMIN);

      expect(storage.obtenerArchivo).toHaveBeenCalledWith('boletos/RV2026-001.pdf');
    });
  });
});

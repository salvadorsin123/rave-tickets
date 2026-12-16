import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConsultarVentasUseCase } from './consultar-ventas.use-case';
import { EventoEntity } from '@domain/entities/evento.entity';
import { VentaEntity } from '@domain/entities/venta.entity';
import { EstadoEvento } from '@domain/enums/estado-evento.enum';
import { RolNombre } from '@domain/enums/rol.enum';
import { EventoRepositoryPort, VentaRepositoryPort } from '@application/ports/repositories.port';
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

// S0: el creador solo ve las ventas de sus eventos.
describe('ConsultarVentasUseCase (propiedad del evento)', () => {
  const venta = new VentaEntity(
    'venta-1',
    'evento-1',
    'Juan',
    null,
    1,
    Dinero.desdeDecimal(500),
    'admin-1',
    new Date(),
  );
  let ventaRepository: jest.Mocked<VentaRepositoryPort>;
  let eventoRepository: jest.Mocked<EventoRepositoryPort>;
  let useCase: ConsultarVentasUseCase;

  beforeEach(() => {
    ventaRepository = {
      findById: jest.fn().mockResolvedValue(venta),
      findAll: jest.fn().mockResolvedValue([]),
      registrarConBoleto: jest.fn(),
    };
    eventoRepository = {
      findById: jest.fn().mockResolvedValue(eventoDe('creador-a')),
      findAll: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      cambiarEstado: jest.fn(),
    };
    useCase = new ConsultarVentasUseCase(ventaRepository, eventoRepository);
  });

  it('el listado del creador se limita a sus eventos', async () => {
    await useCase.execute({ eventoId: 'evento-1' }, CREADOR_A);

    expect(ventaRepository.findAll).toHaveBeenCalledWith({
      eventoId: 'evento-1',
      eventoCreadoPorId: 'creador-a',
    });
  });

  it('el admin lista todas', async () => {
    await useCase.execute({}, ADMIN);

    expect(ventaRepository.findAll).toHaveBeenCalledWith({ eventoCreadoPorId: undefined });
  });

  it('un escaneador no puede listar ventas', async () => {
    await expect(useCase.execute({}, { sub: 'esc-1', rol: RolNombre.ESCANEADOR })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(ventaRepository.findAll).not.toHaveBeenCalled();
  });

  it('obtenerPorId: venta de un evento propio OK, de uno ajeno 403', async () => {
    await expect(useCase.obtenerPorId('venta-1', CREADOR_A)).resolves.toBe(venta);

    eventoRepository.findById.mockResolvedValue(eventoDe('creador-b'));
    await expect(useCase.obtenerPorId('venta-1', CREADOR_A)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('obtenerPorId: el admin ve cualquiera; una venta inexistente sigue siendo 404', async () => {
    eventoRepository.findById.mockResolvedValue(eventoDe('creador-b'));
    await expect(useCase.obtenerPorId('venta-1', ADMIN)).resolves.toBe(venta);

    ventaRepository.findById.mockResolvedValue(null);
    await expect(useCase.obtenerPorId('venta-x', CREADOR_A)).rejects.toBeInstanceOf(NotFoundException);
  });
});

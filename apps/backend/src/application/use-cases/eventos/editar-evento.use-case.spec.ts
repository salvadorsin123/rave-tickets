import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { EditarEventoUseCase } from './editar-evento.use-case';
import { EventoEntity } from '@domain/entities/evento.entity';
import { EstadoEvento } from '@domain/enums/estado-evento.enum';
import { RolNombre } from '@domain/enums/rol.enum';
import { BitacoraRepositoryPort, EventoRepositoryPort } from '@application/ports/repositories.port';

function crearEvento(precioBase: number | null = 500): EventoEntity {
  return new EventoEntity(
    'evento-1',
    'Rave de prueba',
    null,
    new Date('2026-12-31'),
    null,
    null,
    null,
    EstadoEvento.ACTIVO,
    precioBase,
    'admin-1',
    new Date(),
    new Date(),
  );
}

const CONTEXTO = { ejecutadoPorId: 'admin-1', rol: RolNombre.ADMIN, ipAddress: '203.0.113.7' };

// V-28: editar el precio, vender y revertirlo no debe pasar inadvertido.
describe('EditarEventoUseCase (bitacora del cambio de precio)', () => {
  let eventoRepository: jest.Mocked<EventoRepositoryPort>;
  let bitacoraRepository: jest.Mocked<BitacoraRepositoryPort>;
  let useCase: EditarEventoUseCase;

  beforeEach(() => {
    eventoRepository = {
      findById: jest.fn().mockResolvedValue(crearEvento()),
      findAll: jest.fn(),
      create: jest.fn(),
      update: jest.fn(async (evento: EventoEntity) => evento),
      cambiarEstado: jest.fn(),
    };
    bitacoraRepository = { registrar: jest.fn().mockResolvedValue(undefined), findAll: jest.fn() };
    useCase = new EditarEventoUseCase(eventoRepository, bitacoraRepository);
  });

  it('registra EVENTO_PRECIO_CAMBIADO con el valor anterior y el nuevo, usuario e IP', async () => {
    const evento = await useCase.execute('evento-1', { precioBase: 0.01 }, CONTEXTO);

    expect(evento.precioBase).toBe(0.01);
    expect(bitacoraRepository.registrar).toHaveBeenCalledTimes(1);
    expect(bitacoraRepository.registrar).toHaveBeenCalledWith({
      usuarioId: 'admin-1',
      accion: 'EVENTO_PRECIO_CAMBIADO',
      entidadAfectada: 'Evento',
      entidadId: 'evento-1',
      detalles: 'precioBase: 500 -> 0.01',
      ipAddress: '203.0.113.7',
    });
    // Se registra despues de guardar: no queda constancia de un cambio que no se aplico.
    expect(eventoRepository.update.mock.invocationCallOrder[0]).toBeLessThan(
      bitacoraRepository.registrar.mock.invocationCallOrder[0],
    );
  });

  it('registra tambien el paso a sin precio (null) y desde sin precio', async () => {
    await useCase.execute('evento-1', { precioBase: null as unknown as number }, CONTEXTO);
    eventoRepository.findById.mockResolvedValue(crearEvento(null));
    await useCase.execute('evento-1', { precioBase: 250 }, CONTEXTO);

    expect(bitacoraRepository.registrar.mock.calls.map(([e]) => e.detalles)).toEqual([
      'precioBase: 500 -> sin precio',
      'precioBase: sin precio -> 250',
    ]);
  });

  it('no registra nada si el precio no cambia o no se manda', async () => {
    await useCase.execute('evento-1', { precioBase: 500 }, CONTEXTO);
    await useCase.execute('evento-1', { nombre: 'Otro nombre' }, CONTEXTO);

    expect(bitacoraRepository.registrar).not.toHaveBeenCalled();
    expect(eventoRepository.update).toHaveBeenCalledTimes(2);
  });

  it('convierte la fecha ISO del DTO a Date antes de guardar (V-33)', async () => {
    const evento = await useCase.execute('evento-1', { fecha: '2027-01-15T22:00:00Z' }, CONTEXTO);

    expect(evento.fecha).toEqual(new Date('2027-01-15T22:00:00Z'));
    expect(eventoRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ fecha: expect.any(Date) }),
    );
  });

  it('404 si el evento no existe, sin tocar la bitacora', async () => {
    eventoRepository.findById.mockResolvedValue(null);

    await expect(useCase.execute('evento-1', { precioBase: 1 }, CONTEXTO)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(bitacoraRepository.registrar).not.toHaveBeenCalled();
  });
});

// S0: un creador solo edita sus propios eventos (el de crearEvento() es de 'admin-1').
describe('EditarEventoUseCase (propiedad del evento)', () => {
  let eventoRepository: jest.Mocked<EventoRepositoryPort>;
  let bitacoraRepository: jest.Mocked<BitacoraRepositoryPort>;
  let useCase: EditarEventoUseCase;

  beforeEach(() => {
    eventoRepository = {
      findById: jest.fn().mockResolvedValue(crearEvento()),
      findAll: jest.fn(),
      create: jest.fn(),
      update: jest.fn(async (evento: EventoEntity) => evento),
      cambiarEstado: jest.fn(),
    };
    bitacoraRepository = { registrar: jest.fn().mockResolvedValue(undefined), findAll: jest.fn() };
    useCase = new EditarEventoUseCase(eventoRepository, bitacoraRepository);
  });

  it('un creador edita su propio evento', async () => {
    const contexto = { ejecutadoPorId: 'admin-1', rol: RolNombre.CREADOR, ipAddress: null };

    const evento = await useCase.execute('evento-1', { nombre: 'Nuevo nombre' }, contexto);

    expect(evento.nombre).toBe('Nuevo nombre');
    expect(eventoRepository.update).toHaveBeenCalledTimes(1);
  });

  it('un creador recibe 403 en el evento de otro y no se escribe nada', async () => {
    const contexto = { ejecutadoPorId: 'creador-b', rol: RolNombre.CREADOR, ipAddress: null };

    await expect(useCase.execute('evento-1', { precioBase: 1 }, contexto)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(eventoRepository.update).not.toHaveBeenCalled();
    expect(bitacoraRepository.registrar).not.toHaveBeenCalled();
  });

  it('un admin edita el evento de cualquiera', async () => {
    const contexto = { ejecutadoPorId: 'otro-admin', rol: RolNombre.ADMIN, ipAddress: null };

    await useCase.execute('evento-1', { nombre: 'Por admin' }, contexto);

    expect(eventoRepository.update).toHaveBeenCalledTimes(1);
  });
});

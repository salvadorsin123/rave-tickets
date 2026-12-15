import { ConsultarMisEventosUseCase } from './consultar-mis-eventos.use-case';
import { EventoEntity } from '@domain/entities/evento.entity';
import { EstadoEvento } from '@domain/enums/estado-evento.enum';
import { RolNombre } from '@domain/enums/rol.enum';
import { EventoEscaneadorRepositoryPort, EventoRepositoryPort } from '@application/ports/repositories.port';

function eventoDe(id: string, creadoPorId: string): EventoEntity {
  return new EventoEntity(
    id,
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

describe('ConsultarMisEventosUseCase', () => {
  const activos = [eventoDe('evento-a', 'creador-a'), eventoDe('evento-b', 'creador-b')];
  let eventoRepository: jest.Mocked<EventoRepositoryPort>;
  let asignaciones: jest.Mocked<EventoEscaneadorRepositoryPort>;
  let useCase: ConsultarMisEventosUseCase;

  beforeEach(() => {
    eventoRepository = {
      findById: jest.fn(),
      findAll: jest.fn().mockResolvedValue(activos),
      create: jest.fn(),
      update: jest.fn(),
      cambiarEstado: jest.fn(),
    };
    asignaciones = {
      findEscaneadorIds: jest.fn(),
      findEventoIds: jest.fn().mockResolvedValue(['evento-b']),
      estaAsignado: jest.fn(),
      reemplazar: jest.fn(),
    };
    useCase = new ConsultarMisEventosUseCase(eventoRepository, asignaciones);
  });

  it('un admin ve todos los eventos activos', async () => {
    await expect(useCase.execute('admin-1', RolNombre.ADMIN)).resolves.toEqual(activos);
  });

  it('un creador ve solo sus eventos activos (S0)', async () => {
    const eventos = await useCase.execute('creador-a', RolNombre.CREADOR);

    expect(eventos.map((e) => e.id)).toEqual(['evento-a']);
    expect(asignaciones.findEventoIds).not.toHaveBeenCalled();
  });

  it('un escaneador ve solo los eventos a los que esta asignado', async () => {
    const eventos = await useCase.execute('esc-1', RolNombre.ESCANEADOR);

    expect(eventos.map((e) => e.id)).toEqual(['evento-b']);
  });
});

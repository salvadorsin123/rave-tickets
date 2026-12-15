import { ConflictException } from '@nestjs/common';
import { CerrarEventoUseCase } from './cerrar-evento.use-case';
import { EventoEntity } from '@domain/entities/evento.entity';
import { EstadoEvento } from '@domain/enums/estado-evento.enum';
import { RolNombre } from '@domain/enums/rol.enum';
import { EventoRepositoryPort } from '@application/ports/repositories.port';

function crearEvento(estado = EstadoEvento.ACTIVO): EventoEntity {
  return new EventoEntity(
    'evento-1',
    'Rave',
    null,
    new Date('2027-01-15T22:00:00Z'),
    null,
    null,
    null,
    estado,
    500,
    'admin-1',
    new Date(),
    new Date(),
  );
}

const ADMIN = { sub: 'admin-1', rol: RolNombre.ADMIN };

// P-01: cerrar ya no reescribe la fila entera; pasa de activo a cerrado con un CAS.
describe('CerrarEventoUseCase (CAS de estado)', () => {
  let eventoRepository: jest.Mocked<EventoRepositoryPort>;

  beforeEach(() => {
    eventoRepository = {
      findById: jest.fn().mockImplementation(async () => crearEvento()),
      findAll: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      cambiarEstado: jest.fn().mockResolvedValue(true),
    };
  });

  it('cierra con cambiarEstado(activo -> cerrado), sin update de la fila entera', async () => {
    eventoRepository.findById
      .mockResolvedValueOnce(crearEvento())
      .mockResolvedValueOnce(crearEvento(EstadoEvento.CERRADO));

    const cerrado = await new CerrarEventoUseCase(eventoRepository).execute('evento-1', ADMIN);

    expect(eventoRepository.cambiarEstado).toHaveBeenCalledWith(
      'evento-1',
      EstadoEvento.ACTIVO,
      EstadoEvento.CERRADO,
    );
    expect(eventoRepository.update).not.toHaveBeenCalled();
    expect(cerrado.estado).toBe(EstadoEvento.CERRADO);
  });

  it('409 si otro cierre concurrente gano el CAS', async () => {
    eventoRepository.cambiarEstado.mockResolvedValue(false);

    await expect(new CerrarEventoUseCase(eventoRepository).execute('evento-1', ADMIN)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});

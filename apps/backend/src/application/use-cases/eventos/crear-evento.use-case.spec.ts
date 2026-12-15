import { CrearEventoUseCase } from './crear-evento.use-case';
import { EventoRepositoryPort } from '@application/ports/repositories.port';

describe('CrearEventoUseCase', () => {
  it('convierte la fecha ISO del DTO a Date antes de guardar (V-33)', async () => {
    const eventoRepository = { create: jest.fn() } as unknown as jest.Mocked<EventoRepositoryPort>;

    await new CrearEventoUseCase(eventoRepository).execute(
      { nombre: 'Evento', fecha: '2027-01-15T22:00:00.000Z' },
      'admin-1',
    );

    expect(eventoRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ fecha: new Date('2027-01-15T22:00:00.000Z'), creadoPorId: 'admin-1' }),
    );
  });
});

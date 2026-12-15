import { EventoPrismaRepository } from './evento.prisma.repository';
import { PrismaService } from '../prisma.service';
import { EventoEntity } from '@domain/entities/evento.entity';
import { EstadoEvento } from '@domain/enums/estado-evento.enum';

function filaEvento(estado: EstadoEvento) {
  return {
    id: 'evento-1',
    nombre: 'Rave',
    descripcion: null,
    fecha: new Date('2027-01-15T22:00:00Z'),
    lugar: null,
    logoUrl: null,
    imagenFondoUrl: null,
    estado,
    precioBase: null,
    creadoPorId: 'admin-1',
    createdAt: new Date(),
    updatedAt: new Date(),
    permiteReingreso: true,
    maxReingresos: null,
  };
}

// P-01: update() reescribia la fila entera, estado incluido. Un admin que editaba un evento
// leido como activo mientras otro lo cerraba lo volvia a abrir.
describe('EventoPrismaRepository (estado solo por CAS)', () => {
  let update: jest.Mock;
  let updateMany: jest.Mock;
  let repository: EventoPrismaRepository;

  beforeEach(() => {
    update = jest.fn().mockResolvedValue(filaEvento(EstadoEvento.CERRADO));
    updateMany = jest.fn().mockResolvedValue({ count: 1 });
    repository = new EventoPrismaRepository({ evento: { update, updateMany } } as unknown as PrismaService);
  });

  it('update no escribe el estado: editar un evento leido como activo no reabre uno ya cerrado', async () => {
    // El admin leyo el evento cuando aun estaba activo; mientras editaba, otro lo cerro.
    const leidoAntes = new EventoEntity(
      'evento-1',
      'Nuevo nombre',
      null,
      new Date('2027-01-15T22:00:00Z'),
      null,
      null,
      null,
      EstadoEvento.ACTIVO,
      null,
      'admin-1',
      new Date(),
      new Date(),
    );

    const guardado = await repository.update(leidoAntes);

    const { where, data } = update.mock.calls[0][0];
    expect(where).toEqual({ id: 'evento-1' });
    expect(data).not.toHaveProperty('estado');
    expect(data.nombre).toBe('Nuevo nombre');
    // Devuelve la fila de la BD, con el estado que tenga ahi.
    expect(guardado.estado).toBe(EstadoEvento.CERRADO);
  });

  it('cambiarEstado exige el estado esperado en el mismo UPDATE y solo escribe el estado', async () => {
    await expect(
      repository.cambiarEstado('evento-1', EstadoEvento.ACTIVO, EstadoEvento.CERRADO),
    ).resolves.toBe(true);

    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'evento-1', estado: EstadoEvento.ACTIVO },
      data: { estado: EstadoEvento.CERRADO },
    });
  });

  it('cambiarEstado devuelve false si el evento ya no estaba en el estado esperado', async () => {
    updateMany.mockResolvedValue({ count: 0 });

    await expect(
      repository.cambiarEstado('evento-1', EstadoEvento.ACTIVO, EstadoEvento.CERRADO),
    ).resolves.toBe(false);
  });
});

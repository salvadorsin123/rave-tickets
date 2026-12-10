import { BoletoPrismaRepository } from './boleto.prisma.repository';
import { EstadoBoleto } from '@domain/enums/estado-boleto.enum';
import { PrismaService } from '../prisma.service';

describe('BoletoPrismaRepository (compare-and-swap)', () => {
  let updateMany: jest.Mock;
  let repository: BoletoPrismaRepository;

  beforeEach(() => {
    updateMany = jest.fn().mockResolvedValue({ count: 1 });
    repository = new BoletoPrismaRepository({ boleto: { updateMany } } as unknown as PrismaService);
  });

  it('el CAS de ingreso/salida no se aplica sobre un boleto cancelado, reembolsado o bloqueado', async () => {
    await repository.actualizarIngresoAtomico('boleto-1', 0, 2, EstadoBoleto.UTILIZADO);

    const { where } = updateMany.mock.calls[0][0];
    expect(where).toMatchObject({ id: 'boleto-1', personasIngresadas: 0 });
    expect(where.estado.notIn).toEqual(
      expect.arrayContaining([
        EstadoBoleto.CANCELADO,
        EstadoBoleto.REEMBOLSADO,
        EstadoBoleto.BLOQUEADO_POR_FRAUDE,
      ]),
    );
  });

  it('el CAS de ingreso devuelve false si no actualizo ninguna fila', async () => {
    updateMany.mockResolvedValue({ count: 0 });

    await expect(repository.actualizarIngresoAtomico('boleto-1', 0, 2, EstadoBoleto.UTILIZADO)).resolves.toBe(
      false,
    );
  });

  it('cambiarEstadoAtomico exige estado e ingresadas leidos y solo escribe el estado', async () => {
    await expect(
      repository.cambiarEstadoAtomico('boleto-1', EstadoBoleto.PENDIENTE, 0, EstadoBoleto.CANCELADO),
    ).resolves.toBe(true);

    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'boleto-1', estado: EstadoBoleto.PENDIENTE, personasIngresadas: 0 },
      data: { estado: EstadoBoleto.CANCELADO },
    });
  });

  it('cambiarEstadoAtomico devuelve false si el boleto cambio desde la lectura', async () => {
    updateMany.mockResolvedValue({ count: 0 });

    await expect(
      repository.cambiarEstadoAtomico('boleto-1', EstadoBoleto.PENDIENTE, 0, EstadoBoleto.CANCELADO),
    ).resolves.toBe(false);
  });
});

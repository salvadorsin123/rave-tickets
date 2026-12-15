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

  it('el CAS de entrada no toca salidasRegistradas', async () => {
    await repository.actualizarIngresoAtomico('boleto-1', 0, 2, EstadoBoleto.UTILIZADO);

    const { where, data } = updateMany.mock.calls[0][0];
    expect(where).not.toHaveProperty('salidasRegistradas');
    expect(data).toEqual({ personasIngresadas: 2, estado: EstadoBoleto.UTILIZADO });
  });

  it('el CAS de salida con limite exige salidasRegistradas < limite e incrementa el contador', async () => {
    await repository.actualizarIngresoAtomico('boleto-1', 2, 1, EstadoBoleto.PARCIALMENTE_UTILIZADO, {
      maxSalidas: 1,
    });

    const { where, data } = updateMany.mock.calls[0][0];
    expect(where).toMatchObject({ id: 'boleto-1', personasIngresadas: 2, salidasRegistradas: { lt: 1 } });
    expect(data).toEqual({
      personasIngresadas: 1,
      estado: EstadoBoleto.PARCIALMENTE_UTILIZADO,
      salidasRegistradas: { increment: 1 },
    });
  });

  it('el CAS de salida sin limite incrementa el contador sin condicionarlo', async () => {
    await repository.actualizarIngresoAtomico('boleto-1', 1, 0, EstadoBoleto.PENDIENTE, { maxSalidas: null });

    const { where, data } = updateMany.mock.calls[0][0];
    expect(where).not.toHaveProperty('salidasRegistradas');
    expect(data.salidasRegistradas).toEqual({ increment: 1 });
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

  it('rotarToken cambia el hash y borra pdfUrl en un solo UPDATE, solo si el boleto no es terminal', async () => {
    await expect(repository.rotarToken('boleto-1', 'hash-nuevo')).resolves.toBe(true);

    const { where, data } = updateMany.mock.calls[0][0];
    expect(data).toEqual({ tokenValidacionHash: 'hash-nuevo', pdfUrl: null });
    expect(where.id).toBe('boleto-1');
    expect(where.estado.notIn).toEqual(
      expect.arrayContaining([
        EstadoBoleto.CANCELADO,
        EstadoBoleto.REEMBOLSADO,
        EstadoBoleto.BLOQUEADO_POR_FRAUDE,
      ]),
    );
  });

  it('rotarToken devuelve false si no actualizo ninguna fila', async () => {
    updateMany.mockResolvedValue({ count: 0 });

    await expect(repository.rotarToken('boleto-1', 'hash-nuevo')).resolves.toBe(false);
  });

  it('cambiarEstadoAtomico devuelve false si el boleto cambio desde la lectura', async () => {
    updateMany.mockResolvedValue({ count: 0 });

    await expect(
      repository.cambiarEstadoAtomico('boleto-1', EstadoBoleto.PENDIENTE, 0, EstadoBoleto.CANCELADO),
    ).resolves.toBe(false);
  });
});

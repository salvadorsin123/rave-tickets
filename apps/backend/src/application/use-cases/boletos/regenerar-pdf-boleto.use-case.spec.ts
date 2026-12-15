import { NotFoundException } from '@nestjs/common';
import { RegenerarPdfBoletoUseCase } from './regenerar-pdf-boleto.use-case';
import { GenerarBoletoUseCase } from './generar-boleto.use-case';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { VentaEntity } from '@domain/entities/venta.entity';
import { EstadoBoleto } from '@domain/enums/estado-boleto.enum';
import { ReglaDeNegocioError } from '@domain/errors/regla-de-negocio.error';
import { TokenValidacion } from '@domain/value-objects/token-validacion.vo';
import {
  BitacoraRepositoryPort,
  BoletoRepositoryPort,
  VentaRepositoryPort,
} from '@application/ports/repositories.port';

const HASH_VIEJO = TokenValidacion.hashear('token-perdido');

function crearBoleto(
  estado: EstadoBoleto = EstadoBoleto.PENDIENTE,
  tokenValidacionHash: string = HASH_VIEJO,
  pdfUrl: string | null = null,
): BoletoEntity {
  return new BoletoEntity(
    'boleto-1',
    'RV2026-001',
    'venta-1',
    'evento-1',
    tokenValidacionHash,
    2,
    0,
    estado,
    pdfUrl,
    new Date(),
    new Date(),
  );
}

const venta = new VentaEntity('venta-1', 'evento-1', 'Juan Perez', null, 2, 500, 'admin-1', new Date());

describe('RegenerarPdfBoletoUseCase (V-22)', () => {
  let boletoRepository: jest.Mocked<BoletoRepositoryPort>;
  let ventaRepository: jest.Mocked<VentaRepositoryPort>;
  let bitacoraRepository: jest.Mocked<BitacoraRepositoryPort>;
  let generarBoletoUseCase: { execute: jest.Mock };
  let useCase: RegenerarPdfBoletoUseCase;
  // Simula la fila en BD: rotarToken cambia el hash y borra pdfUrl, findById la relee.
  let fila: BoletoEntity;

  beforeEach(() => {
    fila = crearBoleto();
    boletoRepository = {
      findById: jest.fn().mockImplementation(async () => fila),
      findByVentaId: jest.fn(),
      findAll: jest.fn(),
      create: jest.fn(),
      asignarPdfUrl: jest.fn(),
      rotarToken: jest.fn().mockImplementation(async (_id: string, nuevoHash: string) => {
        fila = crearBoleto(fila.estado, nuevoHash, null);
        return true;
      }),
      cambiarEstadoAtomico: jest.fn(),
      actualizarIngresoAtomico: jest.fn(),
    };
    ventaRepository = {
      findById: jest.fn().mockResolvedValue(venta),
      findAll: jest.fn(),
      registrarConBoleto: jest.fn(),
    };
    bitacoraRepository = { registrar: jest.fn().mockResolvedValue(undefined), findAll: jest.fn() };
    generarBoletoUseCase = {
      execute: jest.fn(async (_venta: VentaEntity, boleto: BoletoEntity) => {
        boleto.asignarPdfUrl(`boletos/${boleto.folio}.pdf`);
        return boleto;
      }),
    };
    useCase = new RegenerarPdfBoletoUseCase(
      boletoRepository,
      ventaRepository,
      bitacoraRepository,
      generarBoletoUseCase as unknown as GenerarBoletoUseCase,
    );
  });

  it('rota el token, rehace el PDF con el token nuevo y deja pdfUrl', async () => {
    const boleto = await useCase.execute('boleto-1', 'admin-1');

    const [, nuevoHash] = boletoRepository.rotarToken.mock.calls[0];
    expect(nuevoHash).not.toBe(HASH_VIEJO);
    expect(boleto.tokenValidacionHash).toBe(nuevoHash);
    expect(boleto.pdfUrl).toBe('boletos/RV2026-001.pdf');
    // El QR del PDF nuevo lleva el token cuyo hash quedo guardado.
    const [ventaPdf, boletoPdf, tokenPlano] = generarBoletoUseCase.execute.mock.calls[0];
    expect(ventaPdf).toBe(venta);
    expect(boletoPdf.tokenValidacionHash).toBe(nuevoHash);
    expect(TokenValidacion.hashear(tokenPlano)).toBe(nuevoHash);
    // Primero se rota y despues se sube el PDF.
    expect(boletoRepository.rotarToken.mock.invocationCallOrder[0]).toBeLessThan(
      generarBoletoUseCase.execute.mock.invocationCallOrder[0],
    );
    expect(bitacoraRepository.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        usuarioId: 'admin-1',
        accion: 'BOLETO_PDF_REGENERADO',
        entidadAfectada: 'Boleto',
        entidadId: 'boleto-1',
      }),
    );
  });

  it('tambien sirve para un boleto ya utilizado', async () => {
    fila = crearBoleto(EstadoBoleto.UTILIZADO);

    await expect(useCase.execute('boleto-1', 'admin-1')).resolves.toBeInstanceOf(BoletoEntity);
  });

  it.each([EstadoBoleto.CANCELADO, EstadoBoleto.REEMBOLSADO, EstadoBoleto.BLOQUEADO_POR_FRAUDE])(
    'rechaza con 409 un boleto %s sin rotar el token',
    async (estado) => {
      fila = crearBoleto(estado);

      await expect(useCase.execute('boleto-1', 'admin-1')).rejects.toBeInstanceOf(ReglaDeNegocioError);
      expect(boletoRepository.rotarToken).not.toHaveBeenCalled();
      expect(generarBoletoUseCase.execute).not.toHaveBeenCalled();
    },
  );

  it('rechaza con 409 si el boleto paso a terminal entre la lectura y la rotacion', async () => {
    boletoRepository.rotarToken.mockResolvedValue(false);

    await expect(useCase.execute('boleto-1', 'admin-1')).rejects.toBeInstanceOf(ReglaDeNegocioError);
    expect(generarBoletoUseCase.execute).not.toHaveBeenCalled();
  });

  it('404 si el boleto no existe', async () => {
    boletoRepository.findById.mockResolvedValue(null);

    await expect(useCase.execute('boleto-1', 'admin-1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('si la subida vuelve a fallar, deja constancia en bitacora y propaga el error (se puede reintentar)', async () => {
    generarBoletoUseCase.execute.mockRejectedValue(new Error('bucket no existe'));

    await expect(useCase.execute('boleto-1', 'admin-1')).rejects.toThrow('bucket no existe');
    expect(fila.pdfUrl).toBeNull();
    expect(bitacoraRepository.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'BOLETO_PDF_FALLIDO', entidadId: 'boleto-1' }),
    );
  });
});

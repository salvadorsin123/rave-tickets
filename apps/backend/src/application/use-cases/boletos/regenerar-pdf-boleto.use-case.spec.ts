import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { RegenerarPdfBoletoUseCase } from './regenerar-pdf-boleto.use-case';
import { GenerarBoletoUseCase } from './generar-boleto.use-case';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { EventoEntity } from '@domain/entities/evento.entity';
import { VentaEntity } from '@domain/entities/venta.entity';
import { EstadoBoleto } from '@domain/enums/estado-boleto.enum';
import { EstadoEvento } from '@domain/enums/estado-evento.enum';
import { RolNombre } from '@domain/enums/rol.enum';
import { ReglaDeNegocioError } from '@domain/errors/regla-de-negocio.error';
import { TokenValidacion } from '@domain/value-objects/token-validacion.vo';
import {
  BitacoraRepositoryPort,
  BoletoRepositoryPort,
  EventoRepositoryPort,
  VentaRepositoryPort,
} from '@application/ports/repositories.port';
import { StorageServicePort } from '@application/ports/infrastructure.port';

const HASH_VIEJO = TokenValidacion.hashear('token-perdido');
const IP = '203.0.113.7';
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
  let eventoRepository: { findById: jest.Mock };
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
    eventoRepository = { findById: jest.fn().mockResolvedValue(eventoDe('creador-a')) };
    useCase = new RegenerarPdfBoletoUseCase(
      boletoRepository,
      ventaRepository,
      bitacoraRepository,
      generarBoletoUseCase as unknown as GenerarBoletoUseCase,
      eventoRepository as unknown as EventoRepositoryPort,
    );
  });

  describe('propiedad del evento (S0)', () => {
    it('un creador regenera el PDF de un boleto de su evento', async () => {
      const boleto = await useCase.execute('boleto-1', { sub: 'creador-a', rol: RolNombre.CREADOR }, IP);

      expect(boleto.pdfUrl).toBe('boletos/RV2026-001.pdf');
      expect(eventoRepository.findById).toHaveBeenCalledWith('evento-1');
    });

    it('un creador recibe 403 en un boleto de otro creador y el QR no se invalida', async () => {
      await expect(
        useCase.execute('boleto-1', { sub: 'creador-b', rol: RolNombre.CREADOR }, IP),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(boletoRepository.rotarToken).not.toHaveBeenCalled();
      expect(bitacoraRepository.registrar).not.toHaveBeenCalled();
    });

    it('un escaneador recibe 403 aunque el evento exista', async () => {
      await expect(
        useCase.execute('boleto-1', { sub: 'esc-1', rol: RolNombre.ESCANEADOR }, IP),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(boletoRepository.rotarToken).not.toHaveBeenCalled();
    });
  });

  it('rota el token, rehace el PDF con el token nuevo y deja pdfUrl', async () => {
    const boleto = await useCase.execute('boleto-1', ADMIN, IP);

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
        ipAddress: IP,
      }),
    );
  });

  it('tambien sirve para un boleto ya utilizado', async () => {
    fila = crearBoleto(EstadoBoleto.UTILIZADO);

    await expect(useCase.execute('boleto-1', ADMIN, IP)).resolves.toBeInstanceOf(BoletoEntity);
  });

  it.each([EstadoBoleto.CANCELADO, EstadoBoleto.REEMBOLSADO, EstadoBoleto.BLOQUEADO_POR_FRAUDE])(
    'rechaza con 409 un boleto %s sin rotar el token',
    async (estado) => {
      fila = crearBoleto(estado);

      await expect(useCase.execute('boleto-1', ADMIN, IP)).rejects.toBeInstanceOf(ReglaDeNegocioError);
      expect(boletoRepository.rotarToken).not.toHaveBeenCalled();
      expect(generarBoletoUseCase.execute).not.toHaveBeenCalled();
    },
  );

  it('rechaza con 409 si el boleto paso a terminal entre la lectura y la rotacion', async () => {
    boletoRepository.rotarToken.mockResolvedValue(false);

    await expect(useCase.execute('boleto-1', ADMIN, IP)).rejects.toBeInstanceOf(ReglaDeNegocioError);
    expect(generarBoletoUseCase.execute).not.toHaveBeenCalled();
  });

  it('404 si el boleto no existe', async () => {
    boletoRepository.findById.mockResolvedValue(null);

    await expect(useCase.execute('boleto-1', ADMIN, IP)).rejects.toBeInstanceOf(NotFoundException);
  });

  // V-26: dos regeneraciones intercaladas. A rota el token y se queda subiendo su PDF; B rota
  // despues y termina primero; al final A termina de subir. Se usa el GenerarBoletoUseCase real
  // con un storage en memoria: el PDF al que apunta pdfUrl debe llevar el token vigente.
  it('con dos regeneraciones intercaladas, pdfUrl apunta al PDF del token vigente', async () => {
    const bucket = new Map<string, Buffer>();
    let liberarSubidaA!: () => void;
    let subidaAIniciada!: () => void;
    const subidaAEnCurso = new Promise<void>((r) => (subidaAIniciada = r));
    const storage: jest.Mocked<StorageServicePort> = {
      guardarArchivo: jest.fn<Promise<string>, [string, Buffer, string]>(async (ruta, contenido) => {
        if (storage.guardarArchivo.mock.calls.length === 1) {
          subidaAIniciada();
          await new Promise<void>((r) => (liberarSubidaA = r));
        }
        bucket.set(ruta, contenido);
        return ruta;
      }),
      obtenerArchivo: jest.fn(),
    };
    // Cada lectura es una copia, como una fila leida de la BD.
    boletoRepository.findById.mockImplementation(async () =>
      crearBoleto(fila.estado, fila.tokenValidacionHash, fila.pdfUrl),
    );
    // Contrato del puerto: solo asigna si el hash del boleto sigue siendo el indicado.
    boletoRepository.asignarPdfUrl.mockImplementation(async (_id: string, pdfUrl: string, hash: string) => {
      if (fila.tokenValidacionHash !== hash) return false;
      fila = crearBoleto(fila.estado, fila.tokenValidacionHash, pdfUrl);
      return true;
    });
    const evento = new EventoEntity(
      'evento-1',
      'Rave',
      null,
      new Date(),
      null,
      null,
      null,
      EstadoEvento.ACTIVO,
      250,
      'admin-1',
      new Date(),
      new Date(),
    );
    const generarReal = new GenerarBoletoUseCase(
      { findById: jest.fn().mockResolvedValue(evento) } as unknown as EventoRepositoryPort,
      boletoRepository,
      // El "QR" y el "PDF" son el propio payload: asi se lee que token quedo en el bucket.
      { generarPng: jest.fn(async (payload) => Buffer.from(JSON.stringify(payload))) },
      { generarBoletoPdf: jest.fn(async (datos) => datos.qrPngBuffer) },
      storage,
    );
    useCase = new RegenerarPdfBoletoUseCase(
      boletoRepository,
      ventaRepository,
      bitacoraRepository,
      generarReal,
      eventoRepository as unknown as EventoRepositoryPort,
    );

    const regeneracionA = useCase.execute('boleto-1', ADMIN, IP);
    const resultadoA = regeneracionA.then(
      () => 'ok',
      (e: unknown) => e,
    );
    await subidaAEnCurso;
    await useCase.execute('boleto-1', ADMIN, IP);
    liberarSubidaA();
    const finA = await resultadoA;

    expect(fila.pdfUrl).not.toBeNull();
    const { token } = JSON.parse(bucket.get(fila.pdfUrl as string)!.toString()) as { token: string };
    expect(TokenValidacion.hashear(token)).toBe(fila.tokenValidacionHash);
    // La regeneracion que perdio no reporta exito (409) ni deja BOLETO_PDF_REGENERADO.
    expect(finA).toBeInstanceOf(ReglaDeNegocioError);
    expect(
      bitacoraRepository.registrar.mock.calls.filter(([e]) => e.accion === 'BOLETO_PDF_REGENERADO'),
    ).toHaveLength(1);
  });

  it('si la subida vuelve a fallar, deja constancia en bitacora y propaga el error (se puede reintentar)', async () => {
    generarBoletoUseCase.execute.mockRejectedValue(new Error('bucket no existe'));

    await expect(useCase.execute('boleto-1', ADMIN, IP)).rejects.toThrow('bucket no existe');
    expect(fila.pdfUrl).toBeNull();
    expect(bitacoraRepository.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'BOLETO_PDF_FALLIDO', entidadId: 'boleto-1', ipAddress: IP }),
    );
  });
});

import { ExecutionContext, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { BoletosController } from './boletos.controller';
import { VentasController } from './ventas.controller';
import { RegistrarVentaUseCase } from '@application/use-cases/ventas/registrar-venta.use-case';
import { RegenerarPdfBoletoUseCase } from '@application/use-cases/boletos/regenerar-pdf-boleto.use-case';
import { GenerarBoletoUseCase } from '@application/use-cases/boletos/generar-boleto.use-case';
import {
  BITACORA_REPOSITORY,
  BOLETO_REPOSITORY,
  EVENTO_REPOSITORY,
  VENTA_REPOSITORY,
} from '@application/ports/repositories.port';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { EventoEntity } from '@domain/entities/evento.entity';
import { VentaEntity } from '@domain/entities/venta.entity';
import { EstadoBoleto } from '@domain/enums/estado-boleto.enum';
import { EstadoEvento } from '@domain/enums/estado-evento.enum';
import { JwtAuthGuard } from '@presentation/guards/jwt-auth.guard';
import { RolesGuard } from '@presentation/guards/roles.guard';
import { HttpExceptionFilter } from '@presentation/filters/http-exception.filter';

// V-22: los casos de uso reales detras de los controladores, con repositorios y storage simulados.
const EVENTO_ID = '0b6f0f8e-3c1a-4c55-9a43-3f7f2b9d6a10';
const BOLETO_ID = '7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

function boleto(estado: EstadoBoleto): BoletoEntity {
  return new BoletoEntity(
    BOLETO_ID,
    'RV2026-001',
    'venta-1',
    EVENTO_ID,
    'hash',
    2,
    0,
    estado,
    null,
    new Date(),
    new Date(),
  );
}

describe('PDF del boleto por HTTP (V-22)', () => {
  let app: INestApplication;
  const venta = new VentaEntity('venta-1', EVENTO_ID, 'Juan Perez', null, 2, 500, 'admin-1', new Date());
  const eventoRepository = { findById: jest.fn() };
  const ventaRepository = { findById: jest.fn(), registrarConBoleto: jest.fn() };
  const boletoRepository = { findById: jest.fn(), rotarToken: jest.fn() };
  const bitacoraRepository = { registrar: jest.fn().mockResolvedValue(undefined) };
  const generarBoleto = { execute: jest.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [VentasController, BoletosController],
      providers: [
        RegistrarVentaUseCase,
        RegenerarPdfBoletoUseCase,
        { provide: GenerarBoletoUseCase, useValue: generarBoleto },
        { provide: EVENTO_REPOSITORY, useValue: eventoRepository },
        { provide: VENTA_REPOSITORY, useValue: ventaRepository },
        { provide: BOLETO_REPOSITORY, useValue: boletoRepository },
        { provide: BITACORA_REPOSITORY, useValue: bitacoraRepository },
      ],
    })
      .useMocker(() => ({}))
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (ctx: ExecutionContext) => {
          ctx.switchToHttp().getRequest().user = { sub: 'admin-1', rol: 'admin', tokenVersion: 0 };
          return true;
        },
      })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('POST /ventas responde 201 con pdfPendiente si la venta se guardo pero fallo la subida del PDF', async () => {
    eventoRepository.findById.mockResolvedValue(
      new EventoEntity(
        EVENTO_ID,
        'Ev',
        null,
        new Date(),
        null,
        null,
        null,
        EstadoEvento.ACTIVO,
        250,
        'a',
        new Date(),
        new Date(),
      ),
    );
    ventaRepository.registrarConBoleto.mockResolvedValue({ venta, boleto: boleto(EstadoBoleto.PENDIENTE) });
    generarBoleto.execute.mockRejectedValue(new Error('The specified bucket does not exist'));

    const respuesta = await request(app.getHttpServer())
      .post('/ventas')
      .send({ eventoId: EVENTO_ID, nombreComprador: 'Juan Perez', cantidadPersonas: 2 })
      .expect(201);

    expect(respuesta.body.pdfPendiente).toBe(true);
    expect(respuesta.body.venta.id).toBe('venta-1');
    expect(respuesta.body.boleto).toMatchObject({ id: BOLETO_ID, folio: 'RV2026-001', pdfUrl: null });
    // V-29: sin tokenValidacionHash en la respuesta y con la IP real en la bitacora.
    expect(respuesta.body.boleto.tokenValidacionHash).toBeUndefined();
    expect(bitacoraRepository.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        accion: 'BOLETO_PDF_FALLIDO',
        ipAddress: expect.stringContaining('127.0.0.1'),
      }),
    );
  });

  it('POST /ventas no devuelve tokenValidacionHash y registra la venta sin cobro con la IP (V-29)', async () => {
    eventoRepository.findById.mockResolvedValue(
      new EventoEntity(
        EVENTO_ID,
        'Ev',
        null,
        new Date(),
        null,
        null,
        null,
        EstadoEvento.ACTIVO,
        0,
        'a',
        new Date(),
        new Date(),
      ),
    );
    ventaRepository.registrarConBoleto.mockResolvedValue({ venta, boleto: boleto(EstadoBoleto.PENDIENTE) });
    generarBoleto.execute.mockImplementation(async (_v: VentaEntity, b: BoletoEntity) => {
      b.asignarPdfUrl('boletos/RV2026-001.pdf');
      return b;
    });

    const respuesta = await request(app.getHttpServer())
      .post('/ventas')
      .send({ eventoId: EVENTO_ID, nombreComprador: 'Juan Perez', cantidadPersonas: 2 })
      .expect(201);

    expect(respuesta.body.pdfPendiente).toBe(false);
    expect(respuesta.body.boleto).toEqual({
      id: BOLETO_ID,
      folio: 'RV2026-001',
      ventaId: 'venta-1',
      eventoId: EVENTO_ID,
      personasCompradas: 2,
      personasIngresadas: 0,
      estado: EstadoBoleto.PENDIENTE,
      pdfUrl: 'boletos/RV2026-001.pdf',
    });
    expect(bitacoraRepository.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        accion: 'VENTA_MONTO_CERO',
        ipAddress: expect.stringContaining('127.0.0.1'),
      }),
    );
  });

  it('POST /boletos/:id/regenerar-pdf responde 409 si el boleto esta cancelado', async () => {
    boletoRepository.findById.mockResolvedValue(boleto(EstadoBoleto.CANCELADO));

    await request(app.getHttpServer()).post(`/boletos/${BOLETO_ID}/regenerar-pdf`).expect(409);
    expect(boletoRepository.rotarToken).not.toHaveBeenCalled();
  });

  it('POST /boletos/:id/regenerar-pdf responde 201 con el pdfUrl nuevo', async () => {
    boletoRepository.findById.mockResolvedValue(boleto(EstadoBoleto.PENDIENTE));
    boletoRepository.rotarToken.mockResolvedValue(true);
    ventaRepository.findById.mockResolvedValue(venta);
    generarBoleto.execute.mockImplementation(async (_v: VentaEntity, b: BoletoEntity) => {
      b.asignarPdfUrl('boletos/RV2026-001.pdf');
      return b;
    });

    const respuesta = await request(app.getHttpServer())
      .post(`/boletos/${BOLETO_ID}/regenerar-pdf`)
      .expect(201);

    expect(respuesta.body).toMatchObject({ id: BOLETO_ID, pdfUrl: 'boletos/RV2026-001.pdf' });
    expect(respuesta.body.tokenValidacionHash).toBeUndefined();
    expect(bitacoraRepository.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        accion: 'BOLETO_PDF_REGENERADO',
        ipAddress: expect.stringContaining('127.0.0.1'),
      }),
    );
  });
});

import { INestApplication, ParseUUIDPipe, ValidationPipe } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AdministradoresController } from './administradores.controller';
import { BoletosController } from './boletos.controller';
import { EventosController } from './eventos.controller';
import { UsuariosController } from './usuarios.controller';
import { VentasController } from './ventas.controller';
import { AsignarEscaneadoresUseCase } from '@application/use-cases/eventos/asignar-escaneadores.use-case';
import { JwtAuthGuard } from '@presentation/guards/jwt-auth.guard';
import { RolesGuard } from '@presentation/guards/roles.guard';
import { HttpExceptionFilter } from '@presentation/filters/http-exception.filter';

// Un `:id` que no es UUID llegaba hasta Prisma y reventaba con 500 (V-18/V-20).
// Barre la metadata de los controladores: si alguien agrega un @Param('id') sin
// ParseUUIDPipe, este test lo detecta.
const CONTROLADORES = [
  AdministradoresController,
  BoletosController,
  EventosController,
  UsuariosController,
  VentasController,
];

interface ArgumentoRuta {
  index: number;
  data?: unknown;
  pipes?: unknown[];
}

function paramsSinUuid(controlador: (typeof CONTROLADORES)[number]): string[] {
  const faltantes: string[] = [];
  for (const metodo of Object.getOwnPropertyNames(controlador.prototype)) {
    const args: Record<string, ArgumentoRuta> =
      Reflect.getMetadata(ROUTE_ARGS_METADATA, controlador, metodo) ?? {};
    for (const [clave, arg] of Object.entries(args)) {
      if (!clave.startsWith(`${RouteParamtypes.PARAM}:`)) continue;
      const tieneUuid = (arg.pipes ?? []).some(
        (pipe) => pipe === ParseUUIDPipe || pipe instanceof ParseUUIDPipe,
      );
      if (!tieneUuid) faltantes.push(`${controlador.name}.${metodo}(@Param('${String(arg.data)}'))`);
    }
  }
  return faltantes;
}

describe('@Param de id con ParseUUIDPipe', () => {
  it.each(CONTROLADORES.map((c) => [c.name, c] as const))(
    '%s valida todos sus parametros de ruta como UUID',
    (_nombre, controlador) => {
      expect(paramsSinUuid(controlador)).toEqual([]);
    },
  );

  describe('GET/PUT /eventos/:id/escaneadores (V-20)', () => {
    let app: INestApplication;
    const asignarEscaneadores = { listar: jest.fn(), execute: jest.fn() };

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({ controllers: [EventosController] })
        .useMocker((token) => (token === AsignarEscaneadoresUseCase ? asignarEscaneadores : {}))
        .overrideGuard(JwtAuthGuard)
        .useValue({ canActivate: () => true })
        .overrideGuard(RolesGuard)
        .useValue({ canActivate: () => true })
        .compile();
      app = moduleRef.createNestApplication();
      app.useGlobalPipes(
        new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
      );
      app.useGlobalFilters(new HttpExceptionFilter());
      await app.init();
    });

    afterAll(async () => {
      await app.close();
    });

    it('GET con un id que no es UUID responde 400 sin llegar al caso de uso', async () => {
      await request(app.getHttpServer()).get('/eventos/no-uuid/escaneadores').expect(400);
      expect(asignarEscaneadores.listar).not.toHaveBeenCalled();
    });

    it('PUT con un id que no es UUID responde 400 sin llegar al caso de uso', async () => {
      await request(app.getHttpServer())
        .put('/eventos/no-uuid/escaneadores')
        .send({ escaneadorIds: [] })
        .expect(400);
      expect(asignarEscaneadores.execute).not.toHaveBeenCalled();
    });

    it('GET con un UUID valido llega al caso de uso', async () => {
      const id = '0b6f0f8e-3c1a-4c55-9a43-3f7f2b9d6a10';
      asignarEscaneadores.listar.mockResolvedValue({ escaneadorIds: [] });

      await request(app.getHttpServer()).get(`/eventos/${id}/escaneadores`).expect(200);
      expect(asignarEscaneadores.listar).toHaveBeenCalledWith(id);
    });
  });
});

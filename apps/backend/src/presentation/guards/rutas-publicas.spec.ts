import { Controller, Get, INestApplication, Module, Type, ValidationPipe } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer, Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { STORAGE_SERVICE } from '@application/ports/infrastructure.port';
import { USUARIO_REPOSITORY } from '@application/ports/repositories.port';
import { UsuarioEntity } from '@domain/entities/usuario.entity';
import { RolNombre } from '@domain/enums/rol.enum';
import { PrismaService } from '@infrastructure/persistence/prisma/prisma.service';
import { HttpExceptionFilter } from '@presentation/filters/http-exception.filter';
import { Publica, PUBLICA_KEY } from '@presentation/decorators/publica.decorator';
import { ROLES_KEY } from '@presentation/decorators/roles.decorator';
import {
  CualquierRolAutenticado,
  CUALQUIER_ROL_AUTENTICADO_KEY,
} from '@presentation/decorators/cualquier-rol-autenticado.decorator';

// Las UNICAS rutas que responden sin sesion. Agregar una ruta publica nueva exige marcarla con
// @Publica() Y agregarla aqui; cualquier otra ruta sin token debe responder 401.
const RUTAS_PUBLICAS = ['GET /health', 'POST /auth/login', 'POST /auth/refresh'];

const UUID = '0b6f0f8e-3c1a-4c55-9a43-3f7f2b9d6a10';

// Simulan un controlador que alguien agrega sin acordarse de proteger nada: con el guard por
// controlador quedaba abierto; con el guard global, solo @Publica() lo abre.
@Controller('ruta-nueva-de-prueba')
class RutaNuevaController {
  @Get()
  sinDecorador(): { ok: boolean } {
    return { ok: true };
  }

  @Publica()
  @Get('publica')
  publica(): { ok: boolean } {
    return { ok: true };
  }

  @CualquierRolAutenticado()
  @Get('cualquier-rol')
  cualquierRol(): { ok: boolean } {
    return { ok: true };
  }
}

@Module({ controllers: [RutaNuevaController] })
class RutaNuevaModule {}

interface CapaExpress {
  route?: { path: string; methods: Record<string, boolean> };
}

/** Todas las rutas que Nest registro en Express, como "METODO /ruta". */
function rutasRegistradas(app: INestApplication): string[] {
  const capas: CapaExpress[] = app.getHttpAdapter().getInstance()._router.stack;
  return capas.flatMap((capa) =>
    capa.route
      ? Object.keys(capa.route.methods).map((metodo) => `${metodo.toUpperCase()} ${capa.route!.path}`)
      : [],
  );
}

/**
 * Handlers de todos los controladores que no declaran quien puede usarlos: ni @Publica(), ni
 * @Roles(...), ni @CualquierRolAutenticado() (en el metodo o en la clase). RolesGuard los deniega
 * a todos (403), asi que una ruta asi es un olvido.
 */
function rutasSinDeclaracionDeAcceso(app: INestApplication): { revisadas: number; faltantes: string[] } {
  const reflector = new Reflector();
  const faltantes: string[] = [];
  let revisadas = 0;
  for (const modulo of app.get(ModulesContainer).values()) {
    for (const envoltorio of modulo.controllers.values()) {
      const clase = envoltorio.metatype as Type | null;
      if (!clase) continue;
      for (const nombre of Object.getOwnPropertyNames(clase.prototype)) {
        const handler = clase.prototype[nombre];
        if (nombre === 'constructor' || typeof handler !== 'function') continue;
        if (Reflect.getMetadata(PATH_METADATA, handler) === undefined) continue;
        revisadas++;
        const objetivos = [handler, clase];
        const roles = reflector.getAllAndOverride<string[] | undefined>(ROLES_KEY, objetivos);
        const declarada =
          reflector.getAllAndOverride<boolean>(PUBLICA_KEY, objetivos) ||
          (roles !== undefined && roles.length > 0) ||
          reflector.getAllAndOverride<boolean>(CUALQUIER_ROL_AUTENTICADO_KEY, objetivos);
        if (!declarada) faltantes.push(`${clase.name}.${nombre}`);
      }
    }
  }
  return { revisadas, faltantes };
}

async function estadoSinToken(app: INestApplication, ruta: string): Promise<number> {
  const [metodo, plantilla] = ruta.split(' ');
  const url = plantilla.replace(/:[^/]+/g, UUID);
  const agente = request(app.getHttpServer()) as unknown as Record<string, (url: string) => request.Test>;
  const respuesta = await agente[metodo.toLowerCase()](url).send({});
  return respuesta.status;
}

const SECRETO_ACCESS = 'secreto-de-prueba-access';

describe('Autenticacion global: denegar por defecto salvo @Publica()', () => {
  let app: INestApplication;
  const usuarioRepository = { findById: jest.fn() };

  beforeAll(async () => {
    // ConfigModule.forRoot valida el entorno al importar AppModule: las variables van antes.
    process.env.JWT_ACCESS_SECRET = SECRETO_ACCESS;
    process.env.JWT_REFRESH_SECRET = 'secreto-de-prueba-refresh';
    process.env.MINIO_ENDPOINT = 'localhost';
    process.env.MINIO_ACCESS_KEY = 'prueba';
    process.env.MINIO_SECRET_KEY = 'prueba';
    const { AppModule } = await import('../../app.module');

    // La app completa (todos los modulos y guards globales reales), sin BD ni MinIO: ninguna
    // peticion de este test llega a un repositorio.
    const moduleRef = await Test.createTestingModule({ imports: [AppModule, RutaNuevaModule] })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(STORAGE_SERVICE)
      .useValue({})
      .overrideProvider(USUARIO_REPOSITORY)
      .useValue(usuarioRepository)
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('las rutas que responden sin sesion son exactamente la lista blanca', async () => {
    const rutas = rutasRegistradas(app).filter((ruta) => !ruta.includes('/ruta-nueva-de-prueba'));
    expect(rutas.length).toBeGreaterThan(40);
    expect(rutas).toEqual(expect.arrayContaining(RUTAS_PUBLICAS));

    const abiertas: string[] = [];
    for (const ruta of rutas) {
      const estado = await estadoSinToken(app, ruta);
      if (estado !== 401) abiertas.push(`${ruta} -> ${estado}`);
    }

    expect(abiertas.map((linea) => linea.split(' -> ')[0]).sort()).toEqual([...RUTAS_PUBLICAS].sort());
  });

  it('las rutas publicas siguen respondiendo sin sesion', async () => {
    await request(app.getHttpServer()).get('/health').expect(200, { status: 'ok' });
    // 400 de validacion (body vacio), no 401: el guard no las bloquea.
    await request(app.getHttpServer()).post('/auth/login').send({}).expect(400);
    await request(app.getHttpServer()).post('/auth/refresh').send({}).expect(400);
  });

  it('una ruta nueva sin decoradores exige sesion; con @Publica() no', async () => {
    await request(app.getHttpServer()).get('/ruta-nueva-de-prueba').expect(401);
    await request(app.getHttpServer()).get('/ruta-nueva-de-prueba/publica').expect(200);
  });

  // RolesGuard deniega por defecto (P-07): toda ruta autenticada declara @Roles(...) o
  // @CualquierRolAutenticado(). La unica excepcion es el controlador de prueba de arriba.
  it('toda ruta declara @Publica(), @Roles(...) o @CualquierRolAutenticado()', () => {
    const { revisadas, faltantes } = rutasSinDeclaracionDeAcceso(app);
    expect(revisadas).toBeGreaterThan(40);
    expect(faltantes).toEqual(['RutaNuevaController.sinDecorador']);
  });

  it('un token mal formado o con otra firma responde 401', async () => {
    await request(app.getHttpServer())
      .get('/eventos')
      .set('Authorization', 'Bearer no-es-un-jwt')
      .expect(401);
    const firmadoConOtroSecreto =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ4Iiwicm9sIjoiYWRtaW4iLCJ0b2tlblZlcnNpb24iOjB9.' +
      'c2lnbmF0dXJhLWZhbHNh';
    await request(app.getHttpServer())
      .get('/eventos')
      .set('Authorization', `Bearer ${firmadoConOtroSecreto}`)
      .expect(401);
  });

  // Sin @UseGuards en los controladores, @Roles solo se aplica si RolesGuard tambien es global y
  // corre despues de JwtAuthGuard (necesita req.user).
  describe('con sesion valida, @Roles se sigue aplicando', () => {
    function tokenDe(rol: RolNombre): string {
      usuarioRepository.findById.mockResolvedValue(
        new UsuarioEntity(
          'usuario-1',
          'Ana',
          'ana@rave.local',
          'hash',
          'rol-1',
          rol,
          true,
          new Date(),
          new Date(),
          0,
        ),
      );
      return new JwtService().sign(
        { sub: 'usuario-1', rol, tokenVersion: 0 },
        { secret: SECRETO_ACCESS, expiresIn: '5m' },
      );
    }

    it('una ruta nueva sin @Roles responde 403 a cualquier rol; con @CualquierRolAutenticado() no', async () => {
      for (const rol of [RolNombre.SUPER_ADMIN, RolNombre.ESCANEADOR, RolNombre.CREADOR]) {
        await request(app.getHttpServer())
          .get('/ruta-nueva-de-prueba')
          .set('Authorization', `Bearer ${tokenDe(rol)}`)
          .expect(403);
        await request(app.getHttpServer())
          .get('/ruta-nueva-de-prueba/cualquier-rol')
          .set('Authorization', `Bearer ${tokenDe(rol)}`)
          .expect(200);
      }
    });

    it.each([
      [RolNombre.ESCANEADOR, '/dashboard'],
      [RolNombre.ESCANEADOR, '/usuarios/escaneadores'],
      [RolNombre.ESCANEADOR, '/ventas'],
      [RolNombre.ADMIN, '/auditoria'],
      [RolNombre.ADMIN, '/usuarios/administradores'],
    ])('%s en GET %s responde 403', async (rol, ruta) => {
      await request(app.getHttpServer())
        .get(ruta)
        .set('Authorization', `Bearer ${tokenDe(rol)}`)
        .expect(403);
    });
  });
});

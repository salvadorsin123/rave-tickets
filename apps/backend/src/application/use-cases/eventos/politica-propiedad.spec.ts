import { ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  ConfiguracionRepositoryPort,
  EventoEscaneadorRepositoryPort,
  EventoRepositoryPort,
  UsuarioRepositoryPort,
} from '@application/ports/repositories.port';
import { StorageServicePort } from '@application/ports/infrastructure.port';
import { CrearEventoDto } from '@application/dtos/eventos.dto';
import { EventoEntity } from '@domain/entities/evento.entity';
import { UsuarioEntity } from '@domain/entities/usuario.entity';
import { EstadoEvento } from '@domain/enums/estado-evento.enum';
import { RolNombre } from '@domain/enums/rol.enum';
import { asegurarPropietario, asegurarPropietarioDeEvento, creadorDelAlcance } from './politica-propiedad';
import { AsignarEscaneadoresUseCase } from './asignar-escaneadores.use-case';
import { CerrarEventoUseCase } from './cerrar-evento.use-case';
import { ConsultarEventosUseCase } from './consultar-eventos.use-case';
import { CrearEventoUseCase } from './crear-evento.use-case';
import { DuplicarConfiguracionUseCase } from './duplicar-configuracion.use-case';
import { ObtenerFondoEventoUseCase } from './obtener-fondo-evento.use-case';
import { ObtenerLogoEventoUseCase } from './obtener-logo-evento.use-case';

const ADMIN = { sub: 'admin-1', rol: RolNombre.ADMIN };
const SUPER = { sub: 'super-1', rol: RolNombre.SUPER_ADMIN };
const CREADOR_A = { sub: 'creador-a', rol: RolNombre.CREADOR };
const CREADOR_B = { sub: 'creador-b', rol: RolNombre.CREADOR };
const ESCANEADOR = { sub: 'esc-1', rol: RolNombre.ESCANEADOR };

function eventoDe(creadoPorId: string, id = 'evento-a'): EventoEntity {
  return new EventoEntity(
    id,
    'Rave',
    null,
    new Date('2027-01-15T22:00:00Z'),
    null,
    'eventos-logos/logo.png',
    'eventos-fondos/fondo.png',
    EstadoEvento.ACTIVO,
    500,
    creadoPorId,
    new Date(),
    new Date(),
  );
}

function repoEventos(...eventos: EventoEntity[]): jest.Mocked<EventoRepositoryPort> {
  return {
    findById: jest.fn(async (id: string) => eventos.find((e) => e.id === id) ?? null),
    findAll: jest.fn().mockResolvedValue(eventos),
    create: jest.fn(async (data) => eventoDe(data.creadoPorId)),
    update: jest.fn(async (evento: EventoEntity) => evento),
    cambiarEstado: jest.fn().mockResolvedValue(true),
  };
}

describe('politica de propiedad del evento (S0)', () => {
  const evento = eventoDe('creador-a');

  it('admin y super_admin pasan sobre cualquier evento', () => {
    expect(() => asegurarPropietario(evento, ADMIN)).not.toThrow();
    expect(() => asegurarPropietario(evento, SUPER)).not.toThrow();
  });

  it('el creador pasa solo sobre su evento', () => {
    expect(() => asegurarPropietario(evento, CREADOR_A)).not.toThrow();
    expect(() => asegurarPropietario(evento, CREADOR_B)).toThrow(ForbiddenException);
  });

  it('cualquier otro rol (o uno desconocido) se rechaza aunque coincida el id', () => {
    expect(() => asegurarPropietario(evento, ESCANEADOR)).toThrow(ForbiddenException);
    expect(() => asegurarPropietario(evento, { sub: 'creador-a', rol: 'comprador' })).toThrow(
      ForbiddenException,
    );
  });

  it('asegurarPropietarioDeEvento no consulta el evento para el staff y da 403 si no existe', async () => {
    const eventos = repoEventos(evento);
    await asegurarPropietarioDeEvento('evento-a', ADMIN, eventos);
    expect(eventos.findById).not.toHaveBeenCalled();

    await expect(asegurarPropietarioDeEvento('evento-a', CREADOR_A, eventos)).resolves.toBeUndefined();
    await expect(asegurarPropietarioDeEvento('evento-a', CREADOR_B, eventos)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(asegurarPropietarioDeEvento('no-existe', CREADOR_A, eventos)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('creadorDelAlcance: todo para el staff, lo propio para el creador, nada para otros', () => {
    expect(creadorDelAlcance(ADMIN)).toBeUndefined();
    expect(creadorDelAlcance(SUPER)).toBeUndefined();
    expect(creadorDelAlcance(CREADOR_A)).toBe('creador-a');
    expect(() => creadorDelAlcance(ESCANEADOR)).toThrow(ForbiddenException);
  });
});

describe('casos de uso de eventos con propiedad (S0)', () => {
  let propio: EventoEntity;
  let ajeno: EventoEntity;
  let eventos: jest.Mocked<EventoRepositoryPort>;

  beforeEach(() => {
    propio = eventoDe('creador-a', 'evento-a');
    ajeno = eventoDe('creador-b', 'evento-b');
    eventos = repoEventos(propio, ajeno);
  });

  describe('ConsultarEventosUseCase', () => {
    it('el listado del creador se filtra por sus eventos aunque el filtro traiga otro creador', async () => {
      const useCase = new ConsultarEventosUseCase(eventos);

      await useCase.execute({ estado: EstadoEvento.ACTIVO, creadoPorId: 'creador-b' }, CREADOR_A);

      expect(eventos.findAll).toHaveBeenCalledWith({ estado: EstadoEvento.ACTIVO, creadoPorId: 'creador-a' });
    });

    it('el admin lista todos (sin filtro de creador)', async () => {
      await new ConsultarEventosUseCase(eventos).execute({}, ADMIN);

      expect(eventos.findAll).toHaveBeenCalledWith({ creadoPorId: undefined });
    });

    it('obtenerPorId: propio OK, ajeno 403, admin cualquiera, inexistente 404', async () => {
      const useCase = new ConsultarEventosUseCase(eventos);

      await expect(useCase.obtenerPorId('evento-a', CREADOR_A)).resolves.toBe(propio);
      await expect(useCase.obtenerPorId('evento-b', CREADOR_A)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(useCase.obtenerPorId('evento-b', ADMIN)).resolves.toBe(ajeno);
      await expect(useCase.obtenerPorId('no-existe', CREADOR_A)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('CrearEventoUseCase', () => {
    it('el evento queda a nombre de quien lo crea', async () => {
      // Sin fecha a proposito: este test es de propiedad y no depende del tipo de fecha del DTO.
      await new CrearEventoUseCase(eventos).execute({ nombre: 'Mio' } as CrearEventoDto, CREADOR_A.sub);

      expect(eventos.create).toHaveBeenCalledWith(expect.objectContaining({ creadoPorId: 'creador-a' }));
    });
  });

  describe('CerrarEventoUseCase', () => {
    it('el creador cierra su evento', async () => {
      const cerrado = await new CerrarEventoUseCase(eventos).execute('evento-a', CREADOR_A);

      expect(cerrado.estado).toBe(EstadoEvento.CERRADO);
    });

    it('el creador recibe 403 en un evento ajeno y no se escribe nada', async () => {
      await expect(new CerrarEventoUseCase(eventos).execute('evento-b', CREADOR_A)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(eventos.cambiarEstado).not.toHaveBeenCalled();
      expect(ajeno.estado).toBe(EstadoEvento.ACTIVO);
    });

    it('el admin cierra el evento de cualquiera', async () => {
      await new CerrarEventoUseCase(eventos).execute('evento-b', ADMIN);

      expect(eventos.cambiarEstado).toHaveBeenCalledTimes(1);
    });
  });

  describe('DuplicarConfiguracionUseCase', () => {
    let configuracion: jest.Mocked<ConfiguracionRepositoryPort>;

    beforeEach(() => {
      configuracion = { findByEvento: jest.fn(), upsert: jest.fn(), duplicar: jest.fn() };
    });

    it('el creador duplica entre dos eventos suyos', async () => {
      const otroPropio = eventoDe('creador-a', 'evento-a2');
      const useCase = new DuplicarConfiguracionUseCase(repoEventos(propio, otroPropio), configuracion);

      await useCase.execute('evento-a', 'evento-a2', CREADOR_A);

      expect(configuracion.duplicar).toHaveBeenCalledWith('evento-a', 'evento-a2');
    });

    it.each([
      ['origen ajeno', 'evento-b', 'evento-a'],
      ['destino ajeno', 'evento-a', 'evento-b'],
    ])('el creador recibe 403 con %s y no se copia nada', async (_caso, origen, destino) => {
      const useCase = new DuplicarConfiguracionUseCase(eventos, configuracion);

      await expect(useCase.execute(origen, destino, CREADOR_A)).rejects.toBeInstanceOf(ForbiddenException);
      expect(configuracion.duplicar).not.toHaveBeenCalled();
    });

    it('el admin duplica entre eventos de cualquiera', async () => {
      await new DuplicarConfiguracionUseCase(eventos, configuracion).execute('evento-a', 'evento-b', ADMIN);

      expect(configuracion.duplicar).toHaveBeenCalledTimes(1);
    });
  });

  describe('AsignarEscaneadoresUseCase', () => {
    let asignaciones: jest.Mocked<EventoEscaneadorRepositoryPort>;
    let usuarios: jest.Mocked<UsuarioRepositoryPort>;
    let useCase: AsignarEscaneadoresUseCase;

    beforeEach(() => {
      asignaciones = {
        findEscaneadorIds: jest.fn().mockResolvedValue(['esc-1']),
        findEventoIds: jest.fn(),
        estaAsignado: jest.fn(),
        reemplazar: jest.fn(),
      };
      usuarios = {
        findById: jest.fn(
          async (id: string) =>
            new UsuarioEntity(
              id,
              'Esc',
              'e@rave.local',
              'h',
              'r',
              RolNombre.ESCANEADOR,
              true,
              new Date(),
              new Date(),
            ),
        ),
        findByEmail: jest.fn(),
        findAllByRol: jest.fn(),
        create: jest.fn(),
        actualizarDatos: jest.fn(),
        cambiarPassword: jest.fn(),
        desactivar: jest.fn(),
        reactivar: jest.fn(),
        invalidarSesiones: jest.fn(),
        cambiarRol: jest.fn(),
      };
      useCase = new AsignarEscaneadoresUseCase(eventos, asignaciones, usuarios);
    });

    it('el creador consulta y asigna escaneadores en su evento', async () => {
      await expect(useCase.listar('evento-a', CREADOR_A)).resolves.toEqual({ escaneadorIds: ['esc-1'] });
      await useCase.execute('evento-a', ['esc-1'], CREADOR_A);

      expect(asignaciones.reemplazar).toHaveBeenCalledWith('evento-a', ['esc-1']);
    });

    it('el creador recibe 403 en un evento ajeno: ni lista ni reemplaza', async () => {
      await expect(useCase.listar('evento-b', CREADOR_A)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(useCase.execute('evento-b', ['esc-1'], CREADOR_A)).rejects.toBeInstanceOf(
        ForbiddenException,
      );

      expect(asignaciones.findEscaneadorIds).not.toHaveBeenCalled();
      expect(asignaciones.reemplazar).not.toHaveBeenCalled();
    });

    it('el admin asigna en el evento de cualquiera', async () => {
      await useCase.execute('evento-b', ['esc-1'], ADMIN);

      expect(asignaciones.reemplazar).toHaveBeenCalledWith('evento-b', ['esc-1']);
    });
  });

  describe.each([
    ['ObtenerLogoEventoUseCase', ObtenerLogoEventoUseCase],
    ['ObtenerFondoEventoUseCase', ObtenerFondoEventoUseCase],
  ])('%s', (_nombre, CasoDeUso) => {
    let storage: jest.Mocked<StorageServicePort>;

    beforeEach(() => {
      storage = {
        guardarArchivo: jest.fn(),
        obtenerArchivo: jest.fn().mockResolvedValue(Buffer.from('img')),
      };
    });

    it('el creador descarga la imagen de su evento', async () => {
      await expect(new CasoDeUso(eventos, storage).execute('evento-a', CREADOR_A)).resolves.toMatchObject({
        contentType: 'image/png',
      });
    });

    it('el creador recibe 403 en un evento ajeno sin leer el storage', async () => {
      await expect(new CasoDeUso(eventos, storage).execute('evento-b', CREADOR_A)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(storage.obtenerArchivo).not.toHaveBeenCalled();
    });

    it('el admin descarga la de cualquiera; un evento inexistente sigue siendo 404', async () => {
      await new CasoDeUso(eventos, storage).execute('evento-b', ADMIN);
      expect(storage.obtenerArchivo).toHaveBeenCalledTimes(1);

      await expect(new CasoDeUso(eventos, storage).execute('no-existe', CREADOR_A)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });
});

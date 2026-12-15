import { ForbiddenException } from '@nestjs/common';
import { EventoRepositoryPort, VentaRepositoryPort } from '@application/ports/repositories.port';
import { EventoEntity } from '@domain/entities/evento.entity';
import { VentaEntity } from '@domain/entities/venta.entity';
import { EstadoEvento } from '@domain/enums/estado-evento.enum';
import { RolNombre } from '@domain/enums/rol.enum';
import {
  alcanceEscaneo,
  alcanceEventos,
  asegurarPropietario,
  asegurarPropietarioDeEvento,
  asegurarPuedeDescargarPdf,
  asegurarPuedeEmitirCortesia,
  esStaff,
  esSuperAdmin,
  satisfaceRoles,
} from './politica-acceso';

const ADMIN = { sub: 'admin-1', rol: RolNombre.ADMIN };
const SUPER = { sub: 'super-1', rol: RolNombre.SUPER_ADMIN };
const CREADOR_A = { sub: 'creador-a', rol: RolNombre.CREADOR };
const CREADOR_B = { sub: 'creador-b', rol: RolNombre.CREADOR };
const ESCANEADOR = { sub: 'esc-1', rol: RolNombre.ESCANEADOR };
// Un rol que el sistema todavia no conoce (p. ej. el comprador de S1): se deniega en todo.
const DESCONOCIDO = { sub: 'creador-a', rol: 'comprador' };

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
    create: jest.fn(),
    update: jest.fn(),
    cambiarEstado: jest.fn(),
  };
}

describe('politica de acceso (S0.5)', () => {
  const evento = eventoDe('creador-a');

  it('esStaff y esSuperAdmin', () => {
    expect(esStaff(ADMIN)).toBe(true);
    expect(esStaff(SUPER)).toBe(true);
    expect(esStaff(CREADOR_A)).toBe(false);
    expect(esStaff(ESCANEADOR)).toBe(false);
    expect(esSuperAdmin(SUPER)).toBe(true);
    expect(esSuperAdmin(ADMIN)).toBe(false);
  });

  it('satisfaceRoles: el super_admin cumple lo de admin, pero no al reves; un rol desconocido solo se cumple a si mismo', () => {
    expect(satisfaceRoles(RolNombre.SUPER_ADMIN, [RolNombre.ADMIN])).toBe(true);
    expect(satisfaceRoles(RolNombre.ADMIN, [RolNombre.SUPER_ADMIN])).toBe(false);
    expect(satisfaceRoles(RolNombre.CREADOR, [RolNombre.ADMIN, RolNombre.CREADOR])).toBe(true);
    expect(satisfaceRoles(RolNombre.CREADOR, [RolNombre.ADMIN])).toBe(false);
    expect(satisfaceRoles('comprador', [RolNombre.ADMIN, RolNombre.CREADOR])).toBe(false);
  });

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
    expect(() => asegurarPropietario(evento, DESCONOCIDO)).toThrow(ForbiddenException);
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

  it('alcanceEventos: todo para el staff, lo propio para el creador, nada para otros', () => {
    expect(alcanceEventos(ADMIN)).toBeUndefined();
    expect(alcanceEventos(SUPER)).toBeUndefined();
    expect(alcanceEventos(CREADOR_A)).toBe('creador-a');
    expect(() => alcanceEventos(ESCANEADOR)).toThrow(ForbiddenException);
    expect(() => alcanceEventos(DESCONOCIDO)).toThrow(ForbiddenException);
  });

  it('alcanceEscaneo: todos para el staff, los propios para el creador, los asignados para el resto', () => {
    expect(alcanceEscaneo(ADMIN)).toBe('todos');
    expect(alcanceEscaneo(SUPER)).toBe('todos');
    expect(alcanceEscaneo(CREADOR_A)).toBe('propios');
    expect(alcanceEscaneo(ESCANEADOR)).toBe('asignados');
    expect(alcanceEscaneo(DESCONOCIDO)).toBe('asignados');
  });

  it('cortesias: admin, super_admin y creador; nadie mas', () => {
    expect(() => asegurarPuedeEmitirCortesia(ADMIN)).not.toThrow();
    expect(() => asegurarPuedeEmitirCortesia(SUPER)).not.toThrow();
    expect(() => asegurarPuedeEmitirCortesia(CREADOR_A)).not.toThrow();
    expect(() => asegurarPuedeEmitirCortesia(ESCANEADOR)).toThrow(ForbiddenException);
    expect(() => asegurarPuedeEmitirCortesia(DESCONOCIDO)).toThrow(ForbiddenException);
  });

  it('PDF: el staff no carga la venta; el creador solo descarga lo que el vendio', async () => {
    const ventas = {
      findById: jest.fn().mockResolvedValue({ registradoPorId: 'creador-a' } as VentaEntity),
    } as unknown as jest.Mocked<VentaRepositoryPort>;

    await asegurarPuedeDescargarPdf('venta-1', ADMIN, ventas);
    expect(ventas.findById).not.toHaveBeenCalled();

    await expect(asegurarPuedeDescargarPdf('venta-1', CREADOR_A, ventas)).resolves.toBeUndefined();
    await expect(asegurarPuedeDescargarPdf('venta-1', CREADOR_B, ventas)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});

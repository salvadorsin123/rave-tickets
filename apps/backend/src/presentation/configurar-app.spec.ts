import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Min } from 'class-validator';
import { CrearEventoDto, EditarEventoDto } from '@application/dtos/eventos.dto';
import { ConsultarBoletosQueryDto } from '@application/dtos/boletos.dto';
import { ValidarEntradaDto, ValidarSalidaDto } from '@application/dtos/escaneos.dto';
import { ExportarReporteQueryDto } from '@application/dtos/reportes.dto';
import { RegistrarVentaDto } from '@application/dtos/ventas.dto';
import { crearValidationPipe } from './configurar-app';

const pipe = crearValidationPipe();
const UUID = '0b6f0f8e-3c1a-4c55-9a43-3f7f2b9d6a10';

function validarCuerpo<T>(metatype: new () => T, cuerpo: object): Promise<T> {
  return pipe.transform(cuerpo, { type: 'body', metatype }) as Promise<T>;
}

function validarQuery<T>(metatype: new () => T, query: Record<string, string>): Promise<T> {
  return pipe.transform(query, { type: 'query', metatype }) as Promise<T>;
}

// P-08: con enableImplicitConversion global, el tipo de TypeScript convertia el JSON antes de
// validar: Number(true) === 1, Number("5") === 5, Number("") === 0. El body se valida tal cual.
describe('ValidationPipe global sin conversion implicita (P-08)', () => {
  describe('RegistrarVentaDto.cantidadPersonas', () => {
    const VENTA = { eventoId: UUID, nombreComprador: 'Juan Perez' };

    it('acepta un entero real', async () => {
      const dto = await validarCuerpo(RegistrarVentaDto, { ...VENTA, cantidadPersonas: 5 });
      expect(dto.cantidadPersonas).toBe(5);
    });

    it.each([true, '5', '', '1'])('rechaza %p con 400', async (cantidadPersonas) => {
      await expect(validarCuerpo(RegistrarVentaDto, { ...VENTA, cantidadPersonas })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe.each([
    ['CrearEventoDto', CrearEventoDto, { nombre: 'Evento', fecha: '2027-01-15T22:00:00Z' }],
    ['EditarEventoDto', EditarEventoDto, {}],
  ] as const)('%s.maxReingresos', (_nombre, clase, base) => {
    it.each([0, 3, null])('acepta %p', async (maxReingresos) => {
      const dto = await validarCuerpo(clase, { ...base, maxReingresos });
      expect(dto.maxReingresos).toBe(maxReingresos);
    });

    it.each(['', '3', false, true])('rechaza %p con 400', async (maxReingresos) => {
      await expect(validarCuerpo(clase, { ...base, maxReingresos })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('escaneos: personas por escaneo', () => {
    const BASE = { eventoId: UUID, uuid: UUID, token: 'token' };

    it('acepta enteros reales', async () => {
      await expect(validarCuerpo(ValidarEntradaDto, { ...BASE, personasIngresan: 2 })).resolves.toMatchObject(
        {
          personasIngresan: 2,
        },
      );
      await expect(validarCuerpo(ValidarSalidaDto, { ...BASE, personasSalen: 2 })).resolves.toMatchObject({
        personasSalen: 2,
      });
    });

    it.each(['2', true])('rechaza personasIngresan y personasSalen = %p con 400', async (valor) => {
      await expect(
        validarCuerpo(ValidarEntradaDto, { ...BASE, personasIngresan: valor }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(validarCuerpo(ValidarSalidaDto, { ...BASE, personasSalen: valor })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  // En la query string todo llega como texto: ahi la conversion es explicita, campo por campo.
  describe('query string', () => {
    it('los filtros de texto siguen funcionando', async () => {
      await expect(validarQuery(ConsultarBoletosQueryDto, { eventoId: UUID })).resolves.toMatchObject({
        eventoId: UUID,
      });
    });

    it('las fechas de los reportes se convierten con @Type(() => Date)', async () => {
      const dto = await validarQuery(ExportarReporteQueryDto, {
        tipo: 'ventas',
        formato: 'csv',
        desde: '2027-01-01T00:00:00Z',
      });
      expect(dto.desde).toBeInstanceOf(Date);
      expect(dto.desde?.toISOString()).toBe('2027-01-01T00:00:00.000Z');
    });

    it('un numero de query con @Type(() => Number) se convierte (patron para paginacion)', async () => {
      class QueryPaginadaDto {
        @IsOptional()
        @IsUUID()
        eventoId?: string;

        @IsOptional()
        @Type(() => Number)
        @IsInt()
        @Min(1)
        pagina?: number;
      }

      await expect(validarQuery(QueryPaginadaDto, { eventoId: UUID, pagina: '2' })).resolves.toMatchObject({
        eventoId: UUID,
        pagina: 2,
      });
      await expect(validarQuery(QueryPaginadaDto, { pagina: 'dos' })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });
});

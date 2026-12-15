import { Transform, TransformFnParams } from 'class-transformer';
import { MONTO_MAXIMO } from '@domain/entities/evento.entity';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateBy,
  ValidateIf,
} from 'class-validator';

// Solo las claves que generan los use-cases de subida (prefijo + randomUUID + extension de
// validarImagenJpgPng). Con una clave libre, un admin podia apuntar el logo a cualquier
// objeto del bucket (p. ej. boletos/<folio>.pdf, con el token en claro) y GET
// /eventos/:id/logo se lo servia a cualquier rol, escaneador incluido.
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const CLAVE_LOGO = new RegExp(`^eventos-logos/${UUID}\\.(jpg|png)$`);
const CLAVE_FONDO = new RegExp(`^eventos-fondos/${UUID}\\.(jpg|png)$`);
const MENSAJE_LOGO = 'logoUrl debe ser la clave devuelta por POST /eventos/logo';
const MENSAJE_FONDO = 'imagenFondoUrl debe ser la clave devuelta por POST /eventos/fondo';

// Limites de longitud = VarChar(n) de Evento en schema.prisma.

// Tope de cordura para el limite de reingresos por boleto (V-16).
const MAX_REINGRESOS = 100;

// Con enableImplicitConversion (main.ts), "false" llegaba como Boolean("false") === true y
// dejaba el reingreso activo (V-27); igual, Number("") y Number(false) daban un precio 0.
// Devolver el valor crudo del JSON hace que @IsBoolean/@IsNumber solo acepten valores reales.
const VALOR_CRUDO = ({ obj, key }: TransformFnParams): unknown => obj[key];

// Con @Type(() => Date), 0 y false llegaban como new Date(0) (1970-01-01) y pasaban @IsDate (V-33).
// Se valida el valor crudo como fecha RFC 3339 con zona obligatoria y los casos de uso lo convierten
// a Date. @IsISO8601 no basta: acepta formatos que new Date() no entiende ("2027-W01-1", "2027-015",
// "20270115", fracciones de hora) y daba Invalid Date -> 500, y otros que interpreta mal (anios con
// signo, sin "T" o sin zona, que dependen de la hora del servidor).
const FECHA_RFC3339 = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

// Rango de negocio del instante en UTC. Sin el, "9999-12-31T23:59:59-14:00" caia en el anio 10000,
// que Prisma no puede guardar (500).
const ANIO_MINIMO = 2000;
const ANIO_MAXIMO = 2100;

export function esFechaRfc3339(valor: unknown): boolean {
  if (typeof valor !== 'string') return false;
  const partes = FECHA_RFC3339.exec(valor);
  const instante = Date.parse(valor);
  if (!partes || Number.isNaN(instante)) return false;
  const anioUtc = new Date(instante).getUTCFullYear();
  if (anioUtc < ANIO_MINIMO || anioUtc > ANIO_MAXIMO) return false;
  // Date.parse corre el 30 de febrero al 2 de marzo: el dia tiene que existir en el calendario.
  const [anio, mes, dia] = [Number(partes[1]), Number(partes[2]), Number(partes[3])];
  const calendario = new Date(Date.UTC(anio, mes - 1, dia));
  return (
    calendario.getUTCFullYear() === anio &&
    calendario.getUTCMonth() === mes - 1 &&
    calendario.getUTCDate() === dia
  );
}

const EsFechaRfc3339 = (): PropertyDecorator =>
  ValidateBy({
    name: 'esFechaRfc3339',
    validator: {
      validate: esFechaRfc3339,
      defaultMessage: () => 'fecha debe ser ISO 8601 con zona, p. ej. "2027-01-15T22:00:00Z"',
    },
  });

export class CrearEventoDto {
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  nombre!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  descripcion?: string;

  /** RFC 3339 con zona (p. ej. "2027-01-15T22:00:00.000Z"); el caso de uso lo convierte a Date. */
  @Transform(VALOR_CRUDO)
  @EsFechaRfc3339()
  fecha!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  lugar?: string;

  @IsOptional()
  @IsString()
  @Matches(CLAVE_LOGO, { message: MENSAJE_LOGO })
  @MaxLength(500)
  logoUrl?: string;

  @IsOptional()
  @IsString()
  @Matches(CLAVE_FONDO, { message: MENSAJE_FONDO })
  @MaxLength(500)
  imagenFondoUrl?: string;

  // Decimal(10,2): fuera de rango o con mas de 2 decimales Postgres respondia 500.
  // Valor crudo: con la conversion implicita, "" y false llegaban como 0 (evento gratis).
  @IsOptional()
  @Transform(VALOR_CRUDO)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MONTO_MAXIMO)
  precioBase?: number;

  @IsOptional()
  @Transform(VALOR_CRUDO)
  @IsBoolean()
  permiteReingreso?: boolean;

  /** Salidas registradas por boleto; null = sin limite. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_REINGRESOS)
  maxReingresos?: number | null;
}

export class EditarEventoDto {
  // Omitible pero no null: @IsOptional deja pasar null y la columna es NOT NULL (500 en Prisma).
  @ValidateIf((_dto, valor) => valor !== undefined)
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  nombre?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  descripcion?: string;

  @ValidateIf((_dto, valor) => valor !== undefined)
  @Transform(VALOR_CRUDO)
  @EsFechaRfc3339()
  fecha?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  lugar?: string;

  @IsOptional()
  @IsString()
  @Matches(CLAVE_LOGO, { message: MENSAJE_LOGO })
  @MaxLength(500)
  logoUrl?: string;

  @IsOptional()
  @IsString()
  @Matches(CLAVE_FONDO, { message: MENSAJE_FONDO })
  @MaxLength(500)
  imagenFondoUrl?: string;

  // Decimal(10,2): fuera de rango o con mas de 2 decimales Postgres respondia 500.
  // Valor crudo: con la conversion implicita, "" y false llegaban como 0 (evento gratis).
  @IsOptional()
  @Transform(VALOR_CRUDO)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MONTO_MAXIMO)
  precioBase?: number;

  @IsOptional()
  @Transform(VALOR_CRUDO)
  @IsBoolean()
  permiteReingreso?: boolean;

  /** Salidas registradas por boleto; null = sin limite. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_REINGRESOS)
  maxReingresos?: number | null;
}

export class DuplicarConfiguracionDto {
  @IsUUID()
  eventoDestinoId!: string;
}

export class AsignarEscaneadoresDto {
  /** Lista completa de escaneadores del evento: reemplaza la asignacion anterior. */
  @IsArray()
  @IsUUID(undefined, { each: true })
  escaneadorIds!: string[];
}

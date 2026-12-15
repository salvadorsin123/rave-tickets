import { Type } from 'class-transformer';
import {
  IsArray,
  IsDate,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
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

export class CrearEventoDto {
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  nombre!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  descripcion?: string;

  @Type(() => Date)
  @IsDate()
  fecha!: Date;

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

  @IsOptional()
  @IsNumber()
  @Min(0)
  precioBase?: number;
}

export class EditarEventoDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  nombre?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  descripcion?: string;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  fecha?: Date;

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

  @IsOptional()
  @IsNumber()
  @Min(0)
  precioBase?: number;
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

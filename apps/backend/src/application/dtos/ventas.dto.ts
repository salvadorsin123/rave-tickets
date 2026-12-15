import { Transform } from 'class-transformer';
import {
  Equals,
  IsAscii,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { EMAIL_ASCII, MENSAJE_EMAIL_ASCII, NormalizarEmail } from './email.transform';

/**
 * Tope de personas por boleto: muy por encima de cualquier venta real de un boleto grupal
 * y lejos del limite de la columna Int (2^31-1), que de otro modo daba 500.
 */
export const MAX_PERSONAS_POR_BOLETO = 1000;

export class RegistrarVentaDto {
  @IsUUID()
  eventoId!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(150)
  nombreComprador!: string;

  @IsOptional()
  @NormalizarEmail()
  @IsEmail(EMAIL_ASCII)
  @IsAscii(MENSAJE_EMAIL_ASCII)
  email?: string;

  @IsInt()
  @Min(1)
  @Max(MAX_PERSONAS_POR_BOLETO)
  cantidadPersonas!: number;

  // No hay montoTotal: el importe lo calcula el servidor con el precio vigente del evento
  // (V-10). Si el cliente lo manda, el ValidationPipe (forbidNonWhitelisted) responde 400.

  /** Boleto sin costo (prensa, staff, patrocinador...). Exige motivo y queda en bitacora. */
  @IsOptional()
  // Valida el valor crudo del JSON: con enableImplicitConversion (main.ts) "false" llegaba
  // como Boolean("false") === true y emitia una cortesia (V-27).
  @Transform(({ obj, key }) => obj[key])
  @Equals(true, { message: 'esCortesia solo admite true; para una venta ordinaria omitalo' })
  esCortesia?: boolean;

  @ValidateIf((dto: RegistrarVentaDto) => dto.esCortesia === true || dto.motivoCortesia !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  motivoCortesia?: string;
}

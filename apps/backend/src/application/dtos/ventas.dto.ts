import {
  IsEmail,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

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
  @IsEmail()
  email?: string;

  @IsInt()
  @Min(1)
  @Max(MAX_PERSONAS_POR_BOLETO)
  cantidadPersonas!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  montoTotal?: number;
}

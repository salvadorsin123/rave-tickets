import { IsAscii, IsEmail, IsIn, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { RolNombre } from '@domain/enums/rol.enum';
import { EMAIL_ASCII, MENSAJE_EMAIL_ASCII, NormalizarEmail } from './email.transform';

export class CrearEscaneadorDto {
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  nombre!: string;

  @NormalizarEmail()
  @IsEmail(EMAIL_ASCII)
  @IsAscii(MENSAJE_EMAIL_ASCII)
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;
}

export class CrearAdminDto {
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  nombre!: string;

  @NormalizarEmail()
  @IsEmail(EMAIL_ASCII)
  @IsAscii(MENSAJE_EMAIL_ASCII)
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;
}

export class EditarUsuarioDto {
  // Omitible pero no null: @IsOptional deja pasar null y la columna es NOT NULL (500 en Prisma).
  @ValidateIf((_dto, valor) => valor !== undefined)
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  nombre?: string;

  @ValidateIf((_dto, valor) => valor !== undefined)
  @NormalizarEmail()
  @IsEmail(EMAIL_ASCII)
  @IsAscii(MENSAJE_EMAIL_ASCII)
  email?: string;
}

// El rol creador no se asigna desde aqui: llega con la aprobacion del creador (S1), y el
// invariante del ultimo admin activo de CambiarRolUsuarioUseCase solo cuenta la baja a escaneador.
const ROLES_ASIGNABLES = [RolNombre.SUPER_ADMIN, RolNombre.ADMIN, RolNombre.ESCANEADOR];

export class CambiarRolDto {
  @IsIn(ROLES_ASIGNABLES)
  rol!: RolNombre;
}

export interface RestablecerPasswordResponseDto {
  passwordTemporal: string;
}

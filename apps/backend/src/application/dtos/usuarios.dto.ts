import { IsEmail, IsEnum, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { RolNombre } from '@domain/enums/rol.enum';
import { EMAIL_ASCII, NormalizarEmail } from './email.transform';

export class CrearEscaneadorDto {
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  nombre!: string;

  @NormalizarEmail()
  @IsEmail(EMAIL_ASCII)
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
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;
}

export class EditarUsuarioDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  nombre?: string;

  @IsOptional()
  @NormalizarEmail()
  @IsEmail(EMAIL_ASCII)
  email?: string;
}

export class CambiarRolDto {
  @IsEnum(RolNombre)
  rol!: RolNombre;
}

export interface RestablecerPasswordResponseDto {
  passwordTemporal: string;
}

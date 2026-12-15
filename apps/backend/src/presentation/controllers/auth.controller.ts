import { Body, Controller, HttpCode, HttpStatus, Patch, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import {
  CambiarPasswordPropioDto,
  LoginDto,
  LoginResponseDto,
  RefreshTokenDto,
} from '@application/dtos/auth.dto';
import { LoginUseCase } from '@application/use-cases/auth/login.use-case';
import { RefreshTokenUseCase } from '@application/use-cases/auth/refresh-token.use-case';
import { CerrarSesionUseCase } from '@application/use-cases/auth/cerrar-sesion.use-case';
import { CambiarPasswordPropioUseCase } from '@application/use-cases/usuarios/cambiar-password-propio.use-case';
import { CurrentUser } from '@presentation/decorators/current-user.decorator';
import { Publica } from '@presentation/decorators/publica.decorator';
import { CualquierRolAutenticado } from '@presentation/decorators/cualquier-rol-autenticado.decorator';
import { SinAuditoriaGenerica } from '@presentation/decorators/sin-auditoria-generica.decorator';
import { TokenPayload } from '@application/ports/infrastructure.port';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly loginUseCase: LoginUseCase,
    private readonly refreshTokenUseCase: RefreshTokenUseCase,
    private readonly cerrarSesionUseCase: CerrarSesionUseCase,
    private readonly cambiarPasswordPropioUseCase: CambiarPasswordPropioUseCase,
  ) {}

  // Limite mucho mas estricto que el global (100/min): frena fuerza bruta de credenciales
  // por IP. 10 intentos por minuto deja margen a errores de tecleo legitimos sin permitir
  // barridos de diccionario.
  @Publica()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @SinAuditoriaGenerica()
  async login(@Body() dto: LoginDto, @Req() req: Request): Promise<LoginResponseDto> {
    return this.loginUseCase.execute(dto, req.ip ?? null);
  }

  // Publica: la sesion la prueba el refresh token del body, no un access token (que ya vencio).
  @Publica()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Body() dto: RefreshTokenDto): Promise<{ accessToken: string }> {
    return this.refreshTokenUseCase.execute(dto.refreshToken);
  }

  // Revoca todos los tokens del usuario (incrementa tokenVersion): cierra la sesion en todos
  // sus dispositivos, no solo en el que hace logout.
  @ApiBearerAuth()
  @CualquierRolAutenticado()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@CurrentUser() usuario: TokenPayload): Promise<void> {
    await this.cerrarSesionUseCase.execute(usuario.sub);
  }

  @ApiBearerAuth()
  @CualquierRolAutenticado()
  @Patch('password')
  @HttpCode(HttpStatus.NO_CONTENT)
  async cambiarPasswordPropio(
    @CurrentUser() usuario: TokenPayload,
    @Body() dto: CambiarPasswordPropioDto,
  ): Promise<void> {
    await this.cambiarPasswordPropioUseCase.execute(usuario.sub, dto);
  }
}

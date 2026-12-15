import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import {
  BITACORA_REPOSITORY,
  BitacoraRepositoryPort,
  USUARIO_REPOSITORY,
  UsuarioRepositoryPort,
} from '@application/ports/repositories.port';
import {
  PASSWORD_HASHER,
  PasswordHasherPort,
  TOKEN_SERVICE,
  TokenServicePort,
} from '@application/ports/infrastructure.port';
import { LoginDto, LoginResponseDto } from '@application/dtos/auth.dto';

/**
 * Hash bcrypt (costo 12, el mismo del hasher) de una contrasena aleatoria que se descarto
 * al generarlo: ninguna contrasena coincide con el. Se compara contra el cuando el usuario
 * no existe o esta inactivo para que el 401 tarde lo mismo que con una contrasena erronea
 * y el tiempo de respuesta no revele que correos son cuentas activas.
 */
const HASH_SIN_USUARIO = '$2b$12$85.CwrDm9YyldYt3F./wleWbgIhHRB2cgmd62GS0ltdeipJyaT1j2';

/** Longitud maxima del correo intentado que se guarda en la bitacora de LOGIN_FALLIDO. */
const MAX_EMAIL_BITACORA = 100;

@Injectable()
export class LoginUseCase {
  constructor(
    @Inject(USUARIO_REPOSITORY) private readonly usuarioRepository: UsuarioRepositoryPort,
    @Inject(PASSWORD_HASHER) private readonly passwordHasher: PasswordHasherPort,
    @Inject(TOKEN_SERVICE) private readonly tokenService: TokenServicePort,
    @Inject(BITACORA_REPOSITORY) private readonly bitacoraRepository: BitacoraRepositoryPort,
  ) {}

  async execute(dto: LoginDto, ipAddress: string | null): Promise<LoginResponseDto> {
    const usuario = await this.usuarioRepository.findByEmail(dto.email);
    if (!usuario || !usuario.activo) {
      await this.passwordHasher.comparar(dto.password, HASH_SIN_USUARIO);
      await this.registrarFallido(dto.email, usuario?.id ?? null, ipAddress);
      throw new UnauthorizedException('Credenciales invalidas');
    }

    const passwordValida = await this.passwordHasher.comparar(dto.password, usuario.passwordHash);
    if (!passwordValida) {
      await this.registrarFallido(dto.email, usuario.id, ipAddress);
      throw new UnauthorizedException('Credenciales invalidas');
    }

    await this.bitacoraRepository.registrar({
      usuarioId: usuario.id,
      accion: 'LOGIN',
      entidadAfectada: 'Usuario',
      entidadId: usuario.id,
      detalles: null,
      ipAddress,
    });

    const payload = { sub: usuario.id, rol: usuario.rolNombre, tokenVersion: usuario.tokenVersion };
    return {
      accessToken: this.tokenService.generarAccessToken(payload),
      refreshToken: this.tokenService.generarRefreshToken(payload),
      usuario: { id: usuario.id, nombre: usuario.nombre, email: usuario.email, rol: usuario.rolNombre },
    };
  }

  /**
   * Rastro de fuerza bruta: correo intentado (truncado) e IP del cliente, nunca la
   * contrasena. Se registra en todas las ramas de fallo DESPUES de la comparacion bcrypt,
   * asi que el tiempo de respuesta sigue sin revelar que correos son cuentas activas.
   */
  private async registrarFallido(
    email: string,
    usuarioId: string | null,
    ipAddress: string | null,
  ): Promise<void> {
    await this.bitacoraRepository.registrar({
      usuarioId: null,
      accion: 'LOGIN_FALLIDO',
      entidadAfectada: 'Usuario',
      entidadId: usuarioId,
      detalles: JSON.stringify({ email: email.slice(0, MAX_EMAIL_BITACORA) }),
      ipAddress,
    });
  }
}

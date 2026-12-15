import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { PersistenceModule } from '@modules/persistence.module';
import { InfrastructureModule } from '@modules/infrastructure.module';
import { AuditModule } from '@modules/audit.module';
import { AuthModule } from '@modules/auth.module';
import { UsuariosModule } from '@modules/usuarios.module';
import { EventosModule } from '@modules/eventos.module';
import { VentasModule } from '@modules/ventas.module';
import { BoletosModule } from '@modules/boletos.module';
import { EscaneosModule } from '@modules/escaneos.module';
import { DashboardModule } from '@modules/dashboard.module';
import { ReportesModule } from '@modules/reportes.module';
import { AuditoriaModule } from '@modules/auditoria.module';
import { HealthController } from '@presentation/controllers/health.controller';
import { JwtAuthGuard } from '@presentation/guards/jwt-auth.guard';
import { RolesGuard } from '@presentation/guards/roles.guard';
import { validarEnv } from './config/validar-env';

@Module({
  controllers: [HealthController],
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validarEnv }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => [
        {
          ttl: configService.get<number>('THROTTLE_TTL', 60) * 1000,
          limit: configService.get<number>('THROTTLE_LIMIT', 100),
        },
      ],
    }),
    PersistenceModule,
    InfrastructureModule,
    AuditModule,
    AuthModule,
    UsuariosModule,
    EventosModule,
    VentasModule,
    BoletosModule,
    EscaneosModule,
    DashboardModule,
    ReportesModule,
    AuditoriaModule,
  ],
  // Los guards globales corren en este orden. El throttler va primero para frenar rafagas
  // antes de tocar la BD; JwtAuthGuard deniega por defecto (salvo @Publica()) y deja req.user,
  // que RolesGuard necesita para aplicar @Roles(...). RolesGuard tambien deniega por defecto: una
  // ruta autenticada sin @Roles ni @CualquierRolAutenticado() responde 403.
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}

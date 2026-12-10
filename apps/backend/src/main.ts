import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from '@presentation/filters/http-exception.filter';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Confia solo en el primer salto: el que tiene delante es siempre el BFF de Next (en el
  // stack el backend no publica puertos y solo el frontend llega a el), que manda en
  // X-Forwarded-For la IP real del cliente (CF-Connecting-IP en PRE/PRO; ver
  // apps/frontend/src/lib/ip-cliente.ts). Asi request.ip es esa IP y no la del contenedor
  // del frontend. 'true' confiaria en toda la cadena, lo que un cliente podria falsificar.
  app.set('trust proxy', 1);
  const configService = app.get(ConfigService);

  app.use(helmet());
  app.enableCors({
    origin: configService.get<string>('CORS_ORIGIN', 'http://localhost:3000'),
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());

  // Swagger solo fuera de produccion: en prod expondria el mapa completo de endpoints,
  // DTOs y estructura interna a cualquiera sin autenticacion.
  if (configService.get<string>('NODE_ENV') !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('RAVE API')
      .setDescription('API de venta y validacion de entradas para eventos rave')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
  }

  const port = configService.get<number>('PORT', 3001);
  await app.listen(port);
}

bootstrap();

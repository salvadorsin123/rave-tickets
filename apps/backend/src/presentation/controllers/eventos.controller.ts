import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import {
  AsignarEscaneadoresDto,
  CrearEventoDto,
  DuplicarConfiguracionDto,
  EditarEventoDto,
} from '@application/dtos/eventos.dto';
import { CrearEventoUseCase } from '@application/use-cases/eventos/crear-evento.use-case';
import { EditarEventoUseCase } from '@application/use-cases/eventos/editar-evento.use-case';
import { CerrarEventoUseCase } from '@application/use-cases/eventos/cerrar-evento.use-case';
import { DuplicarConfiguracionUseCase } from '@application/use-cases/eventos/duplicar-configuracion.use-case';
import { ConsultarEventosUseCase } from '@application/use-cases/eventos/consultar-eventos.use-case';
import { SubirLogoEventoUseCase } from '@application/use-cases/eventos/subir-logo-evento.use-case';
import { ObtenerLogoEventoUseCase } from '@application/use-cases/eventos/obtener-logo-evento.use-case';
import { SubirFondoEventoUseCase } from '@application/use-cases/eventos/subir-fondo-evento.use-case';
import { ObtenerFondoEventoUseCase } from '@application/use-cases/eventos/obtener-fondo-evento.use-case';
import { AsignarEscaneadoresUseCase } from '@application/use-cases/eventos/asignar-escaneadores.use-case';
import { EstadoEvento } from '@domain/enums/estado-evento.enum';
import { RolNombre } from '@domain/enums/rol.enum';
import { Roles } from '@presentation/decorators/roles.decorator';
import { CurrentUser } from '@presentation/decorators/current-user.decorator';
import { TokenPayload } from '@application/ports/infrastructure.port';
import { aEventoResponse, EventoResponse } from '@presentation/mappers/evento.mapper';

class ConsultarEventosQueryDto {
  @IsOptional()
  @IsEnum(EstadoEvento)
  estado?: EstadoEvento;
}

@ApiTags('eventos')
@ApiBearerAuth()
// Admin, o un creador sobre sus propios eventos: la propiedad la comprueban los casos de uso
// (application/politicas/politica-acceso.ts). Un escaneador no usa estas rutas (escanea con /escaneos).
@Roles(RolNombre.ADMIN, RolNombre.CREADOR)
@Controller('eventos')
export class EventosController {
  constructor(
    private readonly crearEventoUseCase: CrearEventoUseCase,
    private readonly editarEventoUseCase: EditarEventoUseCase,
    private readonly cerrarEventoUseCase: CerrarEventoUseCase,
    private readonly duplicarConfiguracionUseCase: DuplicarConfiguracionUseCase,
    private readonly consultarEventosUseCase: ConsultarEventosUseCase,
    private readonly subirLogoEventoUseCase: SubirLogoEventoUseCase,
    private readonly obtenerLogoEventoUseCase: ObtenerLogoEventoUseCase,
    private readonly subirFondoEventoUseCase: SubirFondoEventoUseCase,
    private readonly obtenerFondoEventoUseCase: ObtenerFondoEventoUseCase,
    private readonly asignarEscaneadoresUseCase: AsignarEscaneadoresUseCase,
  ) {}

  @Get()
  async listar(
    @Query() query: ConsultarEventosQueryDto,
    @CurrentUser() usuario: TokenPayload,
  ): Promise<EventoResponse[]> {
    const eventos = await this.consultarEventosUseCase.execute({ estado: query.estado }, usuario);
    return eventos.map(aEventoResponse);
  }

  @Get(':id')
  async obtener(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() usuario: TokenPayload,
  ): Promise<EventoResponse> {
    return aEventoResponse(await this.consultarEventosUseCase.obtenerPorId(id, usuario));
  }

  @Get(':id/logo')
  async obtenerLogo(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() usuario: TokenPayload,
  ): Promise<StreamableFile> {
    const { contenido, contentType } = await this.obtenerLogoEventoUseCase.execute(id, usuario);
    return new StreamableFile(contenido, { type: contentType });
  }

  @Get(':id/fondo')
  async obtenerFondo(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() usuario: TokenPayload,
  ): Promise<StreamableFile> {
    const { contenido, contentType } = await this.obtenerFondoEventoUseCase.execute(id, usuario);
    return new StreamableFile(contenido, { type: contentType });
  }

  @Get(':id/escaneadores')
  async listarEscaneadores(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() usuario: TokenPayload,
  ): Promise<{ escaneadorIds: string[] }> {
    return this.asignarEscaneadoresUseCase.listar(id, usuario);
  }

  /** Reemplaza la lista de escaneadores que pueden validar boletos en este evento. */
  @Put(':id/escaneadores')
  async asignarEscaneadores(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AsignarEscaneadoresDto,
    @CurrentUser() usuario: TokenPayload,
  ): Promise<{ escaneadorIds: string[] }> {
    return this.asignarEscaneadoresUseCase.execute(id, dto.escaneadorIds, usuario);
  }

  @Post()
  async crear(@Body() dto: CrearEventoDto, @CurrentUser() usuario: TokenPayload): Promise<EventoResponse> {
    return aEventoResponse(await this.crearEventoUseCase.execute(dto, usuario.sub));
  }

  @Post('logo')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async subirLogo(@UploadedFile() file?: Express.Multer.File): Promise<{ logoUrl: string }> {
    const logoUrl = await this.subirLogoEventoUseCase.execute(file);
    return { logoUrl };
  }

  @Post('fondo')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async subirFondo(@UploadedFile() file?: Express.Multer.File): Promise<{ imagenFondoUrl: string }> {
    const imagenFondoUrl = await this.subirFondoEventoUseCase.execute(file);
    return { imagenFondoUrl };
  }

  @Patch(':id')
  async editar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: EditarEventoDto,
    @CurrentUser() usuario: TokenPayload,
    @Req() req: Request,
  ): Promise<EventoResponse> {
    const evento = await this.editarEventoUseCase.execute(id, dto, {
      ejecutadoPorId: usuario.sub,
      rol: usuario.rol,
      ipAddress: req.ip ?? null,
    });
    return aEventoResponse(evento);
  }

  @Patch(':id/cerrar')
  async cerrar(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() usuario: TokenPayload,
  ): Promise<EventoResponse> {
    return aEventoResponse(await this.cerrarEventoUseCase.execute(id, usuario));
  }

  @Post(':id/duplicar-configuracion')
  // Sin esto, Nest responde 201 con body vacio; el cliente intenta parsear ese body como JSON
  // (solo el caso 204 se trata como "sin body" en apiClient) y lanza un error falso.
  @HttpCode(HttpStatus.NO_CONTENT)
  async duplicarConfiguracion(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DuplicarConfiguracionDto,
    @CurrentUser() usuario: TokenPayload,
  ): Promise<void> {
    await this.duplicarConfiguracionUseCase.execute(id, dto.eventoDestinoId, usuario);
  }
}

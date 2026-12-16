import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { Request } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { RegistrarVentaDto } from '@application/dtos/ventas.dto';
import { RegistrarVentaUseCase } from '@application/use-cases/ventas/registrar-venta.use-case';
import { ConsultarVentasUseCase } from '@application/use-cases/ventas/consultar-ventas.use-case';
import { RolNombre } from '@domain/enums/rol.enum';
import { Roles } from '@presentation/decorators/roles.decorator';
import { CurrentUser } from '@presentation/decorators/current-user.decorator';
import { TokenPayload } from '@application/ports/infrastructure.port';
import { aBoletoResponse, BoletoResponse } from '@presentation/mappers/boleto.mapper';
import { aVentaResponse, VentaResponse } from '@presentation/mappers/venta.mapper';

class ConsultarVentasQueryDto {
  @IsOptional()
  @IsUUID()
  eventoId?: string;
}

@ApiTags('ventas')
@ApiBearerAuth()
// Taquilla: admin, o un creador en sus propios eventos (propiedad en los casos de uso).
@Roles(RolNombre.ADMIN, RolNombre.CREADOR)
@Controller('ventas')
export class VentasController {
  constructor(
    private readonly registrarVentaUseCase: RegistrarVentaUseCase,
    private readonly consultarVentasUseCase: ConsultarVentasUseCase,
  ) {}

  @Get()
  async listar(
    @Query() query: ConsultarVentasQueryDto,
    @CurrentUser() usuario: TokenPayload,
  ): Promise<VentaResponse[]> {
    const ventas = await this.consultarVentasUseCase.execute({ eventoId: query.eventoId }, usuario);
    return ventas.map(aVentaResponse);
  }

  @Get(':id')
  async obtener(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() usuario: TokenPayload,
  ): Promise<VentaResponse> {
    return aVentaResponse(await this.consultarVentasUseCase.obtenerPorId(id, usuario));
  }

  @Post()
  async registrar(
    @Body() dto: RegistrarVentaDto,
    @CurrentUser() usuario: TokenPayload,
    @Req() req: Request,
  ): Promise<{ venta: VentaResponse; boleto: BoletoResponse; pdfPendiente: boolean }> {
    const { venta, boleto, pdfPendiente } = await this.registrarVentaUseCase.execute(
      dto,
      usuario.sub,
      usuario.rol,
      req.ip ?? null,
    );
    // Mismo mapeo que /ventas y /boletos: la respuesta no lleva tokenValidacionHash.
    return { venta: aVentaResponse(venta), boleto: aBoletoResponse(boleto), pdfPendiente };
  }
}

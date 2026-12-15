import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { Request } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { RegistrarVentaDto } from '@application/dtos/ventas.dto';
import {
  RegistrarVentaUseCase,
  VentaConBoleto,
} from '@application/use-cases/ventas/registrar-venta.use-case';
import { ConsultarVentasUseCase } from '@application/use-cases/ventas/consultar-ventas.use-case';
import { VentaEntity } from '@domain/entities/venta.entity';
import { RolNombre } from '@domain/enums/rol.enum';
import { Roles } from '@presentation/decorators/roles.decorator';
import { CurrentUser } from '@presentation/decorators/current-user.decorator';
import { TokenPayload } from '@application/ports/infrastructure.port';
import { aBoletoResponse, BoletoResponse } from '@presentation/controllers/boletos.controller';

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
  ): Promise<VentaEntity[]> {
    return this.consultarVentasUseCase.execute({ eventoId: query.eventoId }, usuario);
  }

  @Get(':id')
  async obtener(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() usuario: TokenPayload,
  ): Promise<VentaEntity> {
    return this.consultarVentasUseCase.obtenerPorId(id, usuario);
  }

  @Post()
  async registrar(
    @Body() dto: RegistrarVentaDto,
    @CurrentUser() usuario: TokenPayload,
    @Req() req: Request,
  ): Promise<Omit<VentaConBoleto, 'boleto'> & { boleto: BoletoResponse }> {
    const resultado = await this.registrarVentaUseCase.execute(dto, usuario.sub, usuario.rol, req.ip ?? null);
    // Mismo mapeo que /boletos: la respuesta no lleva tokenValidacionHash.
    return { ...resultado, boleto: aBoletoResponse(resultado.boleto) };
  }
}

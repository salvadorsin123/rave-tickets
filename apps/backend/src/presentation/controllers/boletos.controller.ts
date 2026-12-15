import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { BloquearFraudeDto, ConsultarBoletosQueryDto } from '@application/dtos/boletos.dto';
import { ConsultarBoletosUseCase } from '@application/use-cases/boletos/consultar-boletos.use-case';
import { CancelarBoletoUseCase } from '@application/use-cases/boletos/cancelar-boleto.use-case';
import { ReembolsarBoletoUseCase } from '@application/use-cases/boletos/reembolsar-boleto.use-case';
import { BloquearFraudeBoletoUseCase } from '@application/use-cases/boletos/bloquear-fraude-boleto.use-case';
import { ObtenerPdfBoletoUseCase } from '@application/use-cases/boletos/obtener-pdf-boleto.use-case';
import { RegenerarPdfBoletoUseCase } from '@application/use-cases/boletos/regenerar-pdf-boleto.use-case';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { RolNombre } from '@domain/enums/rol.enum';
import { Roles } from '@presentation/decorators/roles.decorator';
import { CurrentUser } from '@presentation/decorators/current-user.decorator';
import { SinAuditoriaGenerica } from '@presentation/decorators/sin-auditoria-generica.decorator';
import { TokenPayload } from '@application/ports/infrastructure.port';

/** Respuesta publica de un boleto: sin tokenValidacionHash. Tambien la usa POST /ventas. */
export interface BoletoResponse {
  id: string;
  folio: string;
  ventaId: string;
  eventoId: string;
  personasCompradas: number;
  personasIngresadas: number;
  estado: string;
  pdfUrl: string | null;
}

export function aBoletoResponse(boleto: BoletoEntity): BoletoResponse {
  return {
    id: boleto.id,
    folio: boleto.folio,
    ventaId: boleto.ventaId,
    eventoId: boleto.eventoId,
    personasCompradas: boleto.personasCompradas,
    personasIngresadas: boleto.personasIngresadas,
    estado: boleto.estado,
    pdfUrl: boleto.pdfUrl,
  };
}

@ApiTags('boletos')
@ApiBearerAuth()
@Roles(RolNombre.ADMIN)
@Controller('boletos')
export class BoletosController {
  constructor(
    private readonly consultarBoletosUseCase: ConsultarBoletosUseCase,
    private readonly cancelarBoletoUseCase: CancelarBoletoUseCase,
    private readonly reembolsarBoletoUseCase: ReembolsarBoletoUseCase,
    private readonly bloquearFraudeBoletoUseCase: BloquearFraudeBoletoUseCase,
    private readonly obtenerPdfBoletoUseCase: ObtenerPdfBoletoUseCase,
    private readonly regenerarPdfBoletoUseCase: RegenerarPdfBoletoUseCase,
  ) {}

  // Consultar y descargar: tambien el creador, solo en sus eventos (y el PDF, solo de lo que vendio
  // el; ver ObtenerPdfBoletoUseCase). Regenerar, cancelar, reembolsar y bloquear siguen siendo
  // solo de admin (clase): regenerar invalida el QR que ya tiene el comprador.
  @Roles(RolNombre.ADMIN, RolNombre.CREADOR)
  @Get()
  async listar(
    @Query() query: ConsultarBoletosQueryDto,
    @CurrentUser() usuario: TokenPayload,
  ): Promise<BoletoResponse[]> {
    const boletos = await this.consultarBoletosUseCase.execute(query, usuario);
    return boletos.map(aBoletoResponse);
  }

  @Roles(RolNombre.ADMIN, RolNombre.CREADOR)
  @Get(':id/pdf')
  async descargarPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() usuario: TokenPayload,
  ): Promise<StreamableFile> {
    const { contenido, nombreArchivo } = await this.obtenerPdfBoletoUseCase.execute(id, usuario);
    return new StreamableFile(contenido, {
      type: 'application/pdf',
      disposition: `attachment; filename="${nombreArchivo}"`,
    });
  }

  /** Emite un token nuevo (el QR anterior deja de valer) y rehace el PDF del boleto. */
  @Post(':id/regenerar-pdf')
  @SinAuditoriaGenerica()
  async regenerarPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() usuario: TokenPayload,
    @Req() req: Request,
  ): Promise<BoletoResponse> {
    const boleto = await this.regenerarPdfBoletoUseCase.execute(id, usuario.sub, req.ip ?? null);
    return aBoletoResponse(boleto);
  }

  @Patch(':id/cancelar')
  @SinAuditoriaGenerica()
  async cancelar(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() usuario: TokenPayload,
    @Req() req: Request,
  ): Promise<BoletoResponse> {
    const boleto = await this.cancelarBoletoUseCase.execute(id, usuario.sub, req.ip ?? null);
    return aBoletoResponse(boleto);
  }

  @Patch(':id/reembolsar')
  @SinAuditoriaGenerica()
  async reembolsar(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() usuario: TokenPayload,
    @Req() req: Request,
  ): Promise<BoletoResponse> {
    const boleto = await this.reembolsarBoletoUseCase.execute(id, usuario.sub, req.ip ?? null);
    return aBoletoResponse(boleto);
  }

  @Patch(':id/bloquear-fraude')
  @SinAuditoriaGenerica()
  async bloquearFraude(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BloquearFraudeDto,
    @CurrentUser() usuario: TokenPayload,
    @Req() req: Request,
  ): Promise<BoletoResponse> {
    const boleto = await this.bloquearFraudeBoletoUseCase.execute(
      id,
      usuario.sub,
      dto.motivo ?? null,
      req.ip ?? null,
    );
    return aBoletoResponse(boleto);
  }
}

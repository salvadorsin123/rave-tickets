import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsOptional, IsString, IsUUID } from 'class-validator';
import { ConsultarBitacoraUseCase } from '@application/use-cases/auditoria/consultar-bitacora.use-case';
import { RolNombre } from '@domain/enums/rol.enum';
import { Roles } from '@presentation/decorators/roles.decorator';
import { aBitacoraResponse, BitacoraResponse } from '@presentation/mappers/bitacora.mapper';

class ConsultarBitacoraQueryDto {
  @IsOptional()
  @IsString()
  entidadAfectada?: string;

  @IsOptional()
  @IsUUID()
  entidadId?: string;

  @IsOptional()
  @IsUUID()
  usuarioId?: string;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  desde?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  hasta?: Date;
}

@ApiTags('auditoria')
@ApiBearerAuth()
@Roles(RolNombre.SUPER_ADMIN)
@Controller('auditoria')
export class AuditoriaController {
  constructor(private readonly consultarBitacoraUseCase: ConsultarBitacoraUseCase) {}

  @Get()
  async listar(@Query() query: ConsultarBitacoraQueryDto): Promise<BitacoraResponse[]> {
    const registros = await this.consultarBitacoraUseCase.execute(query);
    return registros.map(aBitacoraResponse);
  }
}

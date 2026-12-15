import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  BITACORA_REPOSITORY,
  BitacoraRepositoryPort,
  BOLETO_REPOSITORY,
  BoletoRepositoryPort,
} from '@application/ports/repositories.port';
import { BoletoEntity } from '@domain/entities/boleto.entity';

@Injectable()
export class BloquearFraudeBoletoUseCase {
  constructor(
    @Inject(BOLETO_REPOSITORY) private readonly boletoRepository: BoletoRepositoryPort,
    @Inject(BITACORA_REPOSITORY) private readonly bitacoraRepository: BitacoraRepositoryPort,
  ) {}

  async execute(
    boletoId: string,
    ejecutadoPorId: string,
    motivo: string | null,
    ipAddress: string | null,
  ): Promise<BoletoEntity> {
    const boleto = await this.boletoRepository.findById(boletoId);
    if (!boleto) {
      throw new NotFoundException('Boleto no encontrado');
    }

    const estadoLeido = boleto.estado;
    boleto.bloquearPorFraude();
    // Solo se aplica si nadie (p. ej. un escaneo simultaneo) toco el boleto desde que se leyo;
    // si no, la escritura deshacia el ingreso o se perdia en silencio.
    const aplicado = await this.boletoRepository.cambiarEstadoAtomico(
      boleto.id,
      estadoLeido,
      boleto.personasIngresadas,
      boleto.estado,
    );
    if (!aplicado) {
      throw new ConflictException('El boleto cambio mientras se procesaba; recargue e intente de nuevo');
    }
    await this.bitacoraRepository.registrar({
      usuarioId: ejecutadoPorId,
      accion: 'BOLETO_BLOQUEADO_POR_FRAUDE',
      entidadAfectada: 'Boleto',
      entidadId: boleto.id,
      detalles: motivo,
      ipAddress,
    });

    return boleto;
  }
}

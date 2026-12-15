import { Inject, Injectable } from '@nestjs/common';
import { BOLETO_REPOSITORY, BoletoRepositoryPort, FiltroBoletos } from '@application/ports/repositories.port';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { Actor, creadorDelAlcance } from '@application/use-cases/eventos/politica-propiedad';

@Injectable()
export class ConsultarBoletosUseCase {
  constructor(@Inject(BOLETO_REPOSITORY) private readonly boletoRepository: BoletoRepositoryPort) {}

  /** Un creador solo ve los boletos de sus eventos; admin y super_admin, todos. */
  async execute(filtro: FiltroBoletos, actor: Actor): Promise<BoletoEntity[]> {
    return this.boletoRepository.findAll({ ...filtro, eventoCreadoPorId: creadorDelAlcance(actor) });
  }
}

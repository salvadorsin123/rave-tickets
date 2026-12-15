import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  BOLETO_REPOSITORY,
  BoletoRepositoryPort,
  EVENTO_REPOSITORY,
  EventoRepositoryPort,
  VENTA_REPOSITORY,
  VentaRepositoryPort,
} from '@application/ports/repositories.port';
import { STORAGE_SERVICE, StorageServicePort } from '@application/ports/infrastructure.port';
import { Actor, asegurarPropietarioDeEvento } from '@application/use-cases/eventos/politica-propiedad';
import { RolNombre } from '@domain/enums/rol.enum';

/** Cubre UC-09 (reenviar) y UC-10 (descargar/reimprimir): ambas recuperan la misma copia almacenada del PDF. */
@Injectable()
export class ObtenerPdfBoletoUseCase {
  constructor(
    @Inject(BOLETO_REPOSITORY) private readonly boletoRepository: BoletoRepositoryPort,
    @Inject(STORAGE_SERVICE) private readonly storageService: StorageServicePort,
    @Inject(EVENTO_REPOSITORY) private readonly eventoRepository: EventoRepositoryPort,
    @Inject(VENTA_REPOSITORY) private readonly ventaRepository: VentaRepositoryPort,
  ) {}

  async execute(boletoId: string, actor: Actor): Promise<{ nombreArchivo: string; contenido: Buffer }> {
    const boleto = await this.boletoRepository.findById(boletoId);
    if (!boleto || !boleto.pdfUrl) {
      throw new NotFoundException('Boleto o PDF no encontrado');
    }
    await asegurarPropietarioDeEvento(boleto.eventoId, actor, this.eventoRepository);
    // El PDF lleva el QR en claro: el creador solo descarga los de su propia taquilla, no los que
    // vendio un admin (o, desde S3, una compra en linea), aunque sean de su evento.
    if (actor.rol === RolNombre.CREADOR) {
      const venta = await this.ventaRepository.findById(boleto.ventaId);
      if (venta?.registradoPorId !== actor.sub) {
        throw new ForbiddenException('Solo puedes descargar los boletos que vendiste en tu taquilla');
      }
    }

    const contenido = await this.storageService.obtenerArchivo(boleto.pdfUrl);
    return { nombreArchivo: `${boleto.folio}.pdf`, contenido };
  }
}

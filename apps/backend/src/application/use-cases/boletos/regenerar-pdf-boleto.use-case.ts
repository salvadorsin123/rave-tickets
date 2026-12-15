import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  BITACORA_REPOSITORY,
  BitacoraRepositoryPort,
  BOLETO_REPOSITORY,
  BoletoRepositoryPort,
  EVENTO_REPOSITORY,
  EventoRepositoryPort,
  VENTA_REPOSITORY,
  VentaRepositoryPort,
} from '@application/ports/repositories.port';
import { GenerarBoletoUseCase } from '@application/use-cases/boletos/generar-boleto.use-case';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { ESTADOS_TERMINALES } from '@domain/enums/estado-boleto.enum';
import { ReglaDeNegocioError } from '@domain/errors/regla-de-negocio.error';
import { TokenValidacion } from '@domain/value-objects/token-validacion.vo';
import { Actor, asegurarPropietarioDeEvento } from '@application/use-cases/eventos/politica-propiedad';

/**
 * Rehace el PDF de un boleto cuyo PDF no se genero o se perdio. Solo se guarda el hash del
 * token, asi que el QR original no se puede reconstruir: se emite un token nuevo y el QR
 * anterior deja de valer. Si dos regeneraciones se solapan, gana la ultima que roto el token;
 * la otra no toca pdfUrl y responde 409 (ver GenerarBoletoUseCase, V-26).
 */
@Injectable()
export class RegenerarPdfBoletoUseCase {
  constructor(
    @Inject(BOLETO_REPOSITORY) private readonly boletoRepository: BoletoRepositoryPort,
    @Inject(VENTA_REPOSITORY) private readonly ventaRepository: VentaRepositoryPort,
    @Inject(BITACORA_REPOSITORY) private readonly bitacoraRepository: BitacoraRepositoryPort,
    private readonly generarBoletoUseCase: GenerarBoletoUseCase,
    @Inject(EVENTO_REPOSITORY) private readonly eventoRepository: EventoRepositoryPort,
  ) {}

  async execute(boletoId: string, actor: Actor, ipAddress: string | null): Promise<BoletoEntity> {
    const boleto = await this.boletoRepository.findById(boletoId);
    if (!boleto) {
      throw new NotFoundException('Boleto no encontrado');
    }
    // Antes de rotar el token: un creador no puede invalidar el QR de un boleto ajeno.
    await asegurarPropietarioDeEvento(boleto.eventoId, actor, this.eventoRepository);
    const ejecutadoPorId = actor.sub;
    if (ESTADOS_TERMINALES.has(boleto.estado)) {
      throw new ReglaDeNegocioError(`No se puede regenerar el PDF de un boleto en estado ${boleto.estado}`);
    }
    const venta = await this.ventaRepository.findById(boleto.ventaId);
    if (!venta) {
      throw new NotFoundException('Venta del boleto no encontrada');
    }

    // Primero se rota el token (y se borra pdfUrl) y despues se sube el PDF: si la subida
    // vuelve a fallar, el boleto queda sin PDF y se puede reintentar, pero nunca queda
    // guardado un PDF con un QR que ya no vale.
    const token = TokenValidacion.generar();
    const rotado = await this.boletoRepository.rotarToken(boleto.id, token.hash);
    if (!rotado) {
      throw new ReglaDeNegocioError('El boleto cambio de estado mientras se procesaba; recargue la lista');
    }
    const boletoRotado = await this.boletoRepository.findById(boleto.id);
    if (!boletoRotado) {
      throw new NotFoundException('Boleto no encontrado');
    }

    let boletoConPdf: BoletoEntity;
    try {
      boletoConPdf = await this.generarBoletoUseCase.execute(venta, boletoRotado, token.valorPlano);
    } catch (error) {
      // El token ya se roto: que quede constancia aunque el PDF no se haya podido subir.
      await this.bitacoraRepository.registrar({
        usuarioId: ejecutadoPorId,
        accion: 'BOLETO_PDF_FALLIDO',
        entidadAfectada: 'Boleto',
        entidadId: boleto.id,
        detalles: `Folio ${boleto.folio}. Token rotado, PDF no generado: ${error instanceof Error ? error.message : String(error)}`,
        ipAddress,
      });
      throw error;
    }
    await this.bitacoraRepository.registrar({
      usuarioId: ejecutadoPorId,
      accion: 'BOLETO_PDF_REGENERADO',
      entidadAfectada: 'Boleto',
      entidadId: boleto.id,
      detalles: `Folio ${boleto.folio}. Se emitio un token nuevo; el QR anterior deja de ser valido`,
      ipAddress,
    });

    return boletoConPdf;
  }
}

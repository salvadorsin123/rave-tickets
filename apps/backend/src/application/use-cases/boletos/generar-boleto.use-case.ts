import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  BOLETO_REPOSITORY,
  BoletoRepositoryPort,
  EVENTO_REPOSITORY,
  EventoRepositoryPort,
} from '@application/ports/repositories.port';
import {
  PDF_GENERATOR,
  PdfGeneratorPort,
  QR_GENERATOR,
  QrGeneratorPort,
  STORAGE_SERVICE,
  StorageServicePort,
} from '@application/ports/infrastructure.port';
import { BoletoEntity } from '@domain/entities/boleto.entity';
import { VentaEntity } from '@domain/entities/venta.entity';
import { ReglaDeNegocioError } from '@domain/errors/regla-de-negocio.error';
import { TokenValidacion } from '@domain/value-objects/token-validacion.vo';

/**
 * UC-29: se ejecuta automaticamente al registrar una venta. El boleto (folio/UUID/token)
 * ya se creo junto con la venta en una sola transaccion (ver VentaRepositoryPort.registrarConBoleto);
 * aqui se embebe el QR en el PDF y se guarda copia en storage.
 */
@Injectable()
export class GenerarBoletoUseCase {
  constructor(
    @Inject(EVENTO_REPOSITORY) private readonly eventoRepository: EventoRepositoryPort,
    @Inject(BOLETO_REPOSITORY) private readonly boletoRepository: BoletoRepositoryPort,
    @Inject(QR_GENERATOR) private readonly qrGenerator: QrGeneratorPort,
    @Inject(PDF_GENERATOR) private readonly pdfGenerator: PdfGeneratorPort,
    @Inject(STORAGE_SERVICE) private readonly storageService: StorageServicePort,
  ) {}

  async execute(venta: VentaEntity, boleto: BoletoEntity, tokenPlano: string): Promise<BoletoEntity> {
    const evento = await this.eventoRepository.findById(venta.eventoId);
    if (!evento) {
      throw new NotFoundException('Evento no encontrado');
    }

    const qrPng = await this.qrGenerator.generarPng({ uuid: boleto.id, token: tokenPlano });
    // Si el logo/fondo no se pueden leer (borrados del storage, ruta invalida, etc.) el
    // boleto se genera igual sin ellos en vez de fallar toda la venta por un detalle decorativo.
    const [logoBuffer, fondoBuffer] = await Promise.all([
      evento.logoUrl ? this.storageService.obtenerArchivo(evento.logoUrl).catch(() => null) : null,
      evento.imagenFondoUrl
        ? this.storageService.obtenerArchivo(evento.imagenFondoUrl).catch(() => null)
        : null,
    ]);
    const pdfBuffer = await this.pdfGenerator.generarBoletoPdf({
      folio: boleto.folio,
      nombreComprador: venta.nombreComprador,
      cantidadPersonas: venta.cantidadPersonas,
      nombreEvento: evento.nombre,
      fechaEvento: evento.fecha,
      lugarEvento: evento.lugar,
      logoBuffer,
      fondoBuffer,
      qrPngBuffer: qrPng,
    });

    // La clave lleva un prefijo del hash del token del QR: con una clave fija por folio, dos
    // regeneraciones simultaneas se pisaban el objeto y la ultima subida ganaba aunque su
    // token ya no fuera el vigente (V-26). Asi cada PDF queda en su propia clave.
    const tokenValidacionHash = TokenValidacion.hashear(tokenPlano);
    const pdfUrl = await this.storageService.guardarArchivo(
      `boletos/${boleto.folio}-${tokenValidacionHash.slice(0, 8)}.pdf`,
      pdfBuffer,
      'application/pdf',
    );
    const asignado = await this.boletoRepository.asignarPdfUrl(boleto.id, pdfUrl, tokenValidacionHash);
    if (!asignado) {
      throw new ReglaDeNegocioError(
        'Otra regeneracion simultanea emitio un token mas reciente; recargue la lista y descargue el PDF vigente',
      );
    }
    boleto.asignarPdfUrl(pdfUrl);

    return boleto;
  }
}

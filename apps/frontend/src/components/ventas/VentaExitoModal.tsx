'use client';

import { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { apiClient, ApiError } from '@/lib/api-client';
import { useToast } from '@/components/ui/Toast';
import { formatoMoneda } from '@/lib/formato-moneda';
import { confirmarRegenerarPdf } from '@/components/boletos/regenerar-pdf';
import type { BoletoResponse, VentaConBoleto } from '@/types/models';

export function VentaExitoModal({ resultado, onClose }: { resultado: VentaConBoleto | null; onClose: () => void }) {
  const { mostrar } = useToast();
  const [descargando, setDescargando] = useState(false);
  const [regenerando, setRegenerando] = useState(false);
  // Boleto regenerado en este modal (el de `resultado` puede venir sin PDF).
  const [boletoRegenerado, setBoletoRegenerado] = useState<BoletoResponse | null>(null);

  if (!resultado) return null;
  const resultadoActual = resultado;
  const boleto = boletoRegenerado?.id === resultado.boleto.id ? boletoRegenerado : resultado.boleto;

  async function descargarPdf() {
    setDescargando(true);
    try {
      await apiClient.download(`boletos/${boleto.id}/pdf`, undefined, `${boleto.folio}.pdf`);
    } catch (error) {
      mostrar(error instanceof ApiError ? error.message : 'No se pudo descargar el PDF', 'error');
    } finally {
      setDescargando(false);
    }
  }

  async function regenerarPdf() {
    if (!confirmarRegenerarPdf(boleto.folio)) return;
    setRegenerando(true);
    try {
      setBoletoRegenerado(await apiClient.post<BoletoResponse>(`boletos/${boleto.id}/regenerar-pdf`));
      mostrar('PDF regenerado', 'success');
    } catch (error) {
      mostrar(error instanceof ApiError ? error.message : 'No se pudo regenerar el PDF', 'error');
    } finally {
      setRegenerando(false);
    }
  }

  function cerrar() {
    setBoletoRegenerado(null);
    onClose();
  }

  return (
    <Modal open onClose={cerrar} title="Venta registrada">
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="text-4xl">🎫</span>
        <p className="text-lg font-bold text-neon-green">Folio {boleto.folio}</p>
        <p className="text-sm text-base-300">
          {resultadoActual.venta.nombreComprador} · {resultadoActual.venta.cantidadPersonas}{' '}
          {resultadoActual.venta.cantidadPersonas === 1 ? 'persona' : 'personas'}
        </p>
        <p className="text-sm font-semibold text-base-100">
          {resultadoActual.venta.esCortesia
            ? `Cortesía (sin costo) · ${resultadoActual.venta.motivoCortesia}`
            : `Total: ${formatoMoneda(resultadoActual.venta.montoTotal)}`}
        </p>
        {boleto.pdfUrl ? (
          <p className="text-xs text-base-500">El PDF con el código QR ya fue generado y almacenado.</p>
        ) : (
          <p className="text-sm text-neon-red">
            La venta quedó registrada, pero no se pudo generar el PDF. Regenéralo antes de entregar el boleto.
          </p>
        )}
        <div className="mt-3 flex gap-2">
          <Button variant="secondary" onClick={cerrar}>
            Cerrar
          </Button>
          {boleto.pdfUrl ? (
            <Button onClick={descargarPdf} loading={descargando}>
              Descargar PDF
            </Button>
          ) : (
            <Button onClick={regenerarPdf} loading={regenerando}>
              Regenerar PDF
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

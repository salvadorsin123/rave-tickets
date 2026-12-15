'use client';

import { FormEvent, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { apiClient, ApiError } from '@/lib/api-client';
import { formatoMoneda } from '@/lib/formato-moneda';
import type { VentaConBoleto } from '@/types/models';

export function VentaFormModal({
  open,
  onClose,
  eventoId,
  precioBase,
  onRegistrada,
}: {
  open: boolean;
  onClose: () => void;
  eventoId: string;
  precioBase: number | null;
  onRegistrada: (resultado: VentaConBoleto) => void;
}) {
  const [nombreComprador, setNombreComprador] = useState('');
  const [email, setEmail] = useState('');
  const [cantidadPersonas, setCantidadPersonas] = useState(1);
  const [esCortesia, setEsCortesia] = useState(false);
  const [motivoCortesia, setMotivoCortesia] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sin precio en el evento el servidor solo acepta cortesias.
  const sinPrecio = precioBase == null;
  const cortesia = esCortesia || sinPrecio;

  function limpiar() {
    setNombreComprador('');
    setEmail('');
    setCantidadPersonas(1);
    setEsCortesia(false);
    setMotivoCortesia('');
    setError(null);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setGuardando(true);
    setError(null);
    try {
      // El importe lo calcula el servidor con el precio vigente del evento: no se envia.
      const resultado = await apiClient.post<VentaConBoleto>('ventas', {
        eventoId,
        nombreComprador,
        email: email || undefined,
        cantidadPersonas,
        ...(cortesia ? { esCortesia: true, motivoCortesia } : {}),
      });
      onRegistrada(resultado);
      limpiar();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo registrar la venta');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        limpiar();
        onClose();
      }}
      title="Nueva venta"
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <Input
          label="Nombre completo del comprador"
          required
          value={nombreComprador}
          onChange={(e) => setNombreComprador(e.target.value)}
        />
        <Input
          label="Correo (opcional)"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Input
          label="Cantidad de personas"
          type="number"
          min={1}
          max={1000}
          required
          value={cantidadPersonas}
          onChange={(e) => setCantidadPersonas(Number(e.target.value))}
        />
        <label className="flex cursor-pointer items-center gap-3 text-sm text-base-100">
          <input
            type="checkbox"
            checked={cortesia}
            disabled={sinPrecio}
            onChange={(e) => setEsCortesia(e.target.checked)}
            className="h-4 w-4 accent-neon-violet"
          />
          Cortesía (sin costo)
        </label>
        {cortesia && (
          <Input
            label="Motivo de la cortesía"
            required
            minLength={3}
            maxLength={255}
            placeholder="Ej. prensa, staff, patrocinador"
            value={motivoCortesia}
            onChange={(e) => setMotivoCortesia(e.target.value)}
          />
        )}
        <p className="text-sm text-base-300">
          {sinPrecio
            ? 'Este evento no tiene precio definido: solo se pueden emitir cortesías.'
            : cortesia
              ? 'Total: sin costo (cortesía).'
              : `Total estimado: ${formatoMoneda(precioBase * cantidadPersonas)} (lo calcula el servidor con el precio vigente).`}
        </p>
        {error && <p className="text-sm text-neon-red">{error}</p>}
        <div className="mt-2 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={guardando}>
            {cortesia ? 'Emitir cortesía' : 'Registrar venta'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

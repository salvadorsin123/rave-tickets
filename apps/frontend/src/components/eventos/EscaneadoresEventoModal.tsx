'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { PageSpinner } from '@/components/ui/Spinner';
import { apiClient, ApiError } from '@/lib/api-client';
import { useToast } from '@/components/ui/Toast';
import type { EventoEntity, UsuarioResponse } from '@/types/models';

/** Asigna que escaneadores pueden validar boletos en la puerta de este evento. */
export function EscaneadoresEventoModal({
  open,
  onClose,
  evento,
}: {
  open: boolean;
  onClose: () => void;
  evento: EventoEntity;
}) {
  const { mostrar } = useToast();
  const [escaneadores, setEscaneadores] = useState<UsuarioResponse[] | null>(null);
  const [seleccionados, setSeleccionados] = useState<Set<string>>(new Set());
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    Promise.all([
      apiClient.get<UsuarioResponse[]>('usuarios/escaneadores'),
      apiClient.get<{ escaneadorIds: string[] }>(`eventos/${evento.id}/escaneadores`),
    ])
      .then(([usuarios, asignacion]) => {
        setEscaneadores(usuarios.filter((u) => u.activo));
        setSeleccionados(new Set(asignacion.escaneadorIds));
      })
      .catch((error) => {
        mostrar(error instanceof ApiError ? error.message : 'No se pudieron cargar los escaneadores', 'error');
        onClose();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evento.id]);

  function alternar(id: string) {
    setSeleccionados((prev) => {
      const siguiente = new Set(prev);
      if (siguiente.has(id)) siguiente.delete(id);
      else siguiente.add(id);
      return siguiente;
    });
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!escaneadores) return;
    setGuardando(true);
    try {
      // Solo se envian escaneadores activos: uno desactivado no puede escanear y el backend lo rechaza.
      const escaneadorIds = escaneadores.filter((u) => seleccionados.has(u.id)).map((u) => u.id);
      await apiClient.put(`eventos/${evento.id}/escaneadores`, { escaneadorIds });
      mostrar('Escaneadores asignados correctamente', 'success');
      onClose();
    } catch (error) {
      mostrar(error instanceof ApiError ? error.message : 'No se pudieron asignar los escaneadores', 'error');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={`Escaneadores de "${evento.nombre}"`}>
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <p className="text-sm text-base-300">
          Solo los escaneadores marcados podrán validar boletos en la puerta de este evento.
        </p>
        {escaneadores === null ? (
          <PageSpinner />
        ) : escaneadores.length === 0 ? (
          <p className="text-sm text-base-400">No hay escaneadores activos.</p>
        ) : (
          <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
            {escaneadores.map((usuario) => (
              <li key={usuario.id}>
                <label className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-sm text-base-100 hover:bg-base-850">
                  <input
                    type="checkbox"
                    checked={seleccionados.has(usuario.id)}
                    onChange={() => alternar(usuario.id)}
                    className="h-4 w-4 accent-neon-violet"
                  />
                  <span className="font-medium">{usuario.nombre}</span>
                  <span className="truncate text-base-400">{usuario.email}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={guardando} disabled={escaneadores === null}>
            Guardar
          </Button>
        </div>
      </form>
    </Modal>
  );
}

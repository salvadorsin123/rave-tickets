'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Html5Qrcode, Html5QrcodeScannerState } from 'html5-qrcode';
import { apiClient, ApiError } from '@/lib/api-client';
import { Select } from '@/components/ui/Field';
import { NoValidadoOverlay, ResultOverlay } from './ResultOverlay';
import { clasificarErrorEscaneo } from './clasificar-error-escaneo';
import { ResultadoEscaneo, TipoEscaneo } from '@/types/enums';
import type { EventoEntity, ResultadoValidacionDto } from '@/types/models';

const ELEMENTO_ID = 'rave-qr-reader';
const MS_VOLVER_VALIDO = 1500;
const MS_VOLVER_NO_VALIDO = 2800;

const RESULTADOS_EXITOSOS = new Set([ResultadoEscaneo.VALIDO, ResultadoEscaneo.SALIDA_VALIDA]);
// Evento en cuya puerta se escanea; se recuerda en el dispositivo entre sesiones.
const STORAGE_EVENTO = 'rave_evento_escaneo';

interface UltimoEscaneo {
  folio: string;
  resultado: ResultadoEscaneo;
}

export function ScannerView() {
  const router = useRouter();
  const lectorRef = useRef<Html5Qrcode | null>(null);
  const bloqueadoRef = useRef(false);
  const modoRef = useRef<TipoEscaneo>(TipoEscaneo.ENTRADA);
  const [modo, setModo] = useState<TipoEscaneo>(TipoEscaneo.ENTRADA);
  // Igual que modoRef: el callback del lector se registra una sola vez al montar, asi que
  // necesita leer el evento seleccionado desde una ref y no desde el estado.
  const eventoIdRef = useRef<string>('');
  const [eventoId, setEventoId] = useState('');
  const [eventos, setEventos] = useState<EventoEntity[] | null>(null);
  const [resultado, setResultado] = useState<ResultadoValidacionDto | null>(null);
  // Mensaje de "no se pudo validar": no es un resultado del boleto y no entra al historial.
  const [noValidado, setNoValidado] = useState<string | null>(null);
  const [errorCamara, setErrorCamara] = useState<string | null>(null);
  const [ultimos, setUltimos] = useState<UltimoEscaneo[]>([]);

  function cambiarModo(nuevoModo: TipoEscaneo) {
    modoRef.current = nuevoModo;
    setModo(nuevoModo);
  }

  function cambiarEvento(id: string) {
    eventoIdRef.current = id;
    setEventoId(id);
    try {
      if (id) window.localStorage.setItem(STORAGE_EVENTO, id);
      else window.localStorage.removeItem(STORAGE_EVENTO);
    } catch {
      // Sin localStorage (modo privado): solo se pierde el recordatorio del evento.
    }
  }

  useEffect(() => {
    apiClient
      .get<EventoEntity[]>('escaneos/mis-eventos')
      .then((data) => {
        setEventos(data);
        let guardado: string | null = null;
        try {
          guardado = window.localStorage.getItem(STORAGE_EVENTO);
        } catch {
          guardado = null;
        }
        const inicial = data.find((e) => e.id === guardado) ?? (data.length === 1 ? data[0] : undefined);
        cambiarEvento(inicial?.id ?? '');
      })
      .catch(() => setEventos([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const lector = new Html5Qrcode(ELEMENTO_ID);
    lectorRef.current = lector;

    lector
      .start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: 250 },
        (texto) => void onQrDetectado(texto),
        () => undefined,
      )
      .catch(() => setErrorCamara('No se pudo acceder a la cámara. Verifica los permisos del navegador.'));

    return () => {
      // html5-qrcode lanza de forma sincrona (no solo via promesa rechazada) si stop() se
      // llama cuando el escaner nunca llego a SCANNING/PAUSED (p.ej. permiso de camara
      // denegado). Eso rompia la navegacion del lado del cliente a cualquier otra pagina:
      // React desmonta este componente, este cleanup tira la excepcion sin capturar, y
      // Next.js muestra la pantalla generica "Application error". Una recarga completa no
      // lo mostraba porque el documento se descarta antes de correr este cleanup.
      const estado = lector.getState();
      if (estado === Html5QrcodeScannerState.SCANNING || estado === Html5QrcodeScannerState.PAUSED) {
        lector.stop().catch(() => undefined);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onQrDetectado(texto: string) {
    if (bloqueadoRef.current) return;
    bloqueadoRef.current = true;

    if (!eventoIdRef.current) {
      mostrarResultado({ resultado: ResultadoEscaneo.INVALIDO, mensaje: 'Selecciona el evento antes de escanear' });
      return;
    }

    let qr: { uuid: string; token: string };
    try {
      qr = JSON.parse(texto);
    } catch {
      mostrarResultado({ resultado: ResultadoEscaneo.INVALIDO, mensaje: 'QR NO VALIDO' });
      return;
    }

    // Cada escaneo fisico representa a una sola persona cruzando la puerta. Si se omitiera
    // este campo, el backend registraria de un solo golpe TODO el cupo disponible (o todas
    // las personas dentro, en modo salida) del boleto, lo cual rompia el contador
    // "X / Y personas" que se muestra en pantalla.
    const esSalida = modoRef.current === TipoEscaneo.SALIDA;
    const endpoint = esSalida ? 'escaneos/validar-salida' : 'escaneos/validar';
    const base = { uuid: qr.uuid, token: qr.token, eventoId: eventoIdRef.current };
    const payload = esSalida ? { ...base, personasSalen: 1 } : { ...base, personasIngresan: 1 };

    try {
      const respuesta = await apiClient.post<ResultadoValidacionDto>(endpoint, payload);
      mostrarResultado(respuesta);
    } catch (error) {
      // Solo un rechazo del contenido del QR es "QR NO VALIDO". Sin red, un 5xx o un 403 no
      // dicen nada del boleto: rechazarlo dejaria fuera a quien pago (P-23).
      const clasificacion = clasificarErrorEscaneo(error);
      if (clasificacion === 'sesion') {
        router.replace('/login?redirect=/escanear');
        return;
      }
      if (clasificacion === 'reintentar') {
        mostrarNoValidado(error instanceof ApiError ? error.message : 'Sin conexión con el servidor');
        return;
      }
      const mensaje = error instanceof ApiError ? error.message : 'Error al validar el boleto';
      mostrarResultado({ resultado: ResultadoEscaneo.INVALIDO, mensaje });
    }
  }

  function mostrarNoValidado(mensaje: string) {
    setNoValidado(mensaje);
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate([60, 60, 60, 60, 60]);
    }
    setTimeout(() => {
      setNoValidado(null);
      bloqueadoRef.current = false;
    }, MS_VOLVER_NO_VALIDO);
  }

  function mostrarResultado(dto: ResultadoValidacionDto) {
    setResultado(dto);

    const exitoso = RESULTADOS_EXITOSOS.has(dto.resultado);
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(exitoso ? 150 : [100, 80, 100]);
    }

    setUltimos((prev) => [{ folio: dto.boleto?.folio ?? '—', resultado: dto.resultado }, ...prev].slice(0, 5));

    const espera = exitoso ? MS_VOLVER_VALIDO : MS_VOLVER_NO_VALIDO;
    setTimeout(() => {
      setResultado(null);
      bloqueadoRef.current = false;
    }, espera);
  }

  return (
    <div className="relative flex flex-col items-center gap-4 p-4">
      <h1 className="text-sm font-medium text-base-300">Escaneando…</h1>

      <div className="w-full max-w-sm">
        {eventos === null ? null : eventos.length === 0 ? (
          <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-center text-sm text-amber-200">
            No tienes eventos activos asignados. Pide a un administrador que te asigne a un evento.
          </p>
        ) : (
          <Select label="Evento" value={eventoId} onChange={(e) => cambiarEvento(e.target.value)}>
            <option value="">Selecciona el evento</option>
            {eventos.map((evento) => (
              <option key={evento.id} value={evento.id}>
                {evento.nombre}
              </option>
            ))}
          </Select>
        )}
      </div>

      <div className="flex w-full max-w-sm overflow-hidden rounded-full border border-base-700 bg-base-900/80 p-1">
        <button
          type="button"
          onClick={() => cambiarModo(TipoEscaneo.ENTRADA)}
          className={`flex-1 rounded-full px-3 py-2 text-sm font-semibold transition-colors ${
            modo === TipoEscaneo.ENTRADA ? 'bg-emerald-600 text-white' : 'text-base-400'
          }`}
        >
          Entrada
        </button>
        <button
          type="button"
          onClick={() => cambiarModo(TipoEscaneo.SALIDA)}
          className={`flex-1 rounded-full px-3 py-2 text-sm font-semibold transition-colors ${
            modo === TipoEscaneo.SALIDA ? 'bg-cyan-600 text-white' : 'text-base-400'
          }`}
        >
          Salida
        </button>
      </div>

      <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-base-700 bg-black">
        <div id={ELEMENTO_ID} className="w-full" />
      </div>

      {errorCamara && <p className="max-w-sm text-center text-sm text-neon-red">{errorCamara}</p>}

      {ultimos.length > 0 && (
        <div className="w-full max-w-sm rounded-xl border border-base-700 bg-base-900/80 p-3">
          <h2 className="mb-2 text-xs font-semibold uppercase text-base-400">Últimos escaneos</h2>
          <ul className="flex flex-col gap-1 text-sm">
            {ultimos.map((u, i) => (
              <li key={i} className="flex items-center gap-2 text-base-300">
                <span>{RESULTADOS_EXITOSOS.has(u.resultado) ? '✅' : '❌'}</span>
                <span>{u.folio}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {resultado && <ResultOverlay resultado={resultado} />}
      {noValidado && <NoValidadoOverlay mensaje={noValidado} />}
    </div>
  );
}

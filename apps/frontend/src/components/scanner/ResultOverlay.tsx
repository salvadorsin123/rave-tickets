import { ZONA_HORARIA_MX } from '@/lib/fecha-mexico';
import type { ResultadoValidacionDto } from '@/types/models';
import { ESTILO_NO_VALIDADO, estiloDeResultado } from './estilos-resultado';

export function ResultOverlay({ resultado }: { resultado: ResultadoValidacionDto }) {
  const estilo = estiloDeResultado(resultado.resultado);

  return (
    <div className={`fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 p-6 text-center text-white ${estilo.bg}`}>
      <span className="text-6xl">{estilo.icono}</span>
      <h1 className="text-2xl font-extrabold tracking-wide">{estilo.titulo}</h1>
      {resultado.evento && <span className="text-base font-semibold opacity-90">{resultado.evento.nombre}</span>}

      {resultado.boleto && (
        <div className="mt-2 flex flex-col gap-1 text-lg">
          <span className="font-semibold">{resultado.boleto.nombreComprador}</span>
          <span>Boleto {resultado.boleto.folio}</span>
          <span>
            {resultado.boleto.personasIngresadas} / {resultado.boleto.personasCompradas} personas
          </span>
          <span className="text-sm opacity-80">
            Compra: {new Date(resultado.boleto.fechaCompra).toLocaleDateString('es-MX', { timeZone: ZONA_HORARIA_MX })}
          </span>
        </div>
      )}

      {resultado.primerIngreso && (
        <div className="mt-2 flex flex-col gap-1 text-base opacity-90">
          <span>Primer ingreso:</span>
          <span>{new Date(resultado.primerIngreso.fechaHora).toLocaleString('es-MX', { timeZone: ZONA_HORARIA_MX })}</span>
          <span>Escaneador: {resultado.primerIngreso.escaneadorNombre}</span>
        </div>
      )}

      {!resultado.boleto && !resultado.primerIngreso && <p className="text-base opacity-90">{resultado.mensaje}</p>}
    </div>
  );
}

/** No hubo resultado del servidor (sin red, 5xx, 403...): ni verde ni rojo, solo reintentar. */
export function NoValidadoOverlay({ mensaje }: { mensaje: string }) {
  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 p-6 text-center text-white ${ESTILO_NO_VALIDADO.bg}`}
    >
      <span className="text-6xl">{ESTILO_NO_VALIDADO.icono}</span>
      <h1 className="text-2xl font-extrabold tracking-wide">{ESTILO_NO_VALIDADO.titulo}</h1>
      <p className="text-base opacity-90">{mensaje}</p>
      <p className="text-sm opacity-80">El boleto no se rechazó: vuelve a escanearlo.</p>
    </div>
  );
}

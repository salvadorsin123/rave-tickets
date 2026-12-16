export const TRANSACCION = Symbol('TRANSACCION');

/**
 * Compone varias escrituras de repositorio en una sola transaccion: se confirman juntas o se
 * revierten juntas si `fn` lanza. Una llamada anidada se une a la transaccion que ya esta abierta.
 * Dentro de `fn` van solo escrituras de BD: nada de llamadas de red ni de la bitacora
 * best-effort, que deben ir despues del commit.
 *
 * OJO: solo participan los metodos de repositorio que usan `clienteActual` (hoy
 * `BoletoRepository.findById`, `BoletoRepository.actualizarIngresoAtomico` y
 * `EscaneoRepository.create`). Cualquier otro metodo escribe fuera de la transaccion. Antes de
 * usar este puerto con otros repositorios (p. ej. pedidos en S3), pasalos a `clienteActual`.
 */
export interface TransaccionPort {
  ejecutar<T>(fn: () => Promise<T>): Promise<T>;
}

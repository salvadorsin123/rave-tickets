export const TRANSACCION = Symbol('TRANSACCION');

/**
 * Compone varias escrituras de repositorio en una sola transaccion: todo lo que `fn` escriba
 * a traves de los repositorios se confirma junto o se revierte junto si `fn` lanza. Una
 * llamada anidada se une a la transaccion que ya esta abierta.
 * Dentro de `fn` van solo escrituras de BD: nada de llamadas de red ni de la bitacora
 * best-effort, que deben ir despues del commit.
 */
export interface TransaccionPort {
  ejecutar<T>(fn: () => Promise<T>): Promise<T>;
}

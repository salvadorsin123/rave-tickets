/**
 * Violacion de una regla de negocio del dominio (p. ej. cancelar un boleto ya
 * cancelado o vender en un evento cerrado). El dominio no conoce HTTP: el filtro
 * de excepciones de presentation la traduce a 409 Conflict.
 */
export class ReglaDeNegocioError extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = 'ReglaDeNegocioError';
  }
}

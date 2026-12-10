// El parametro ?redirect= del login lo controla quien arma el enlace. router.push() con una
// URL que no es del mismo origen hace window.location.assign(), asi que un valor como
// "javascript:..." ejecuta codigo y "https://..." es un open redirect. Solo se aceptan rutas
// internas: empiezan con "/" pero no con "//" ni "/\" (el navegador las trata como
// "//host"), y sin espacios ni caracteres de control (el parser de URL descarta tabs y
// saltos de linea, con lo que "/\t/evil" acabaria siendo "//evil").
const RUTA_INTERNA = /^\/(?![/\\])[^\s\\]*$/;

/** Devuelve `ruta` si es una ruta interna de la app; si no, `porDefecto`. */
export function rutaInternaSegura(ruta: string | null | undefined, porDefecto: string): string {
  return ruta && RUTA_INTERNA.test(ruta) ? ruta : porDefecto;
}

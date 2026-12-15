// Cabeceras de seguridad de las paginas. Las aplica middleware.ts en cada peticion porque la
// CSP lleva un nonce nuevo por respuesta. El helmet del backend no sirve aqui: el navegador
// solo habla con Next.

/**
 * CSP con nonce (patron oficial de Next): solo ejecutan los <script> que traen el nonce de
 * esta respuesta, y 'strict-dynamic' deja que esos carguen los chunks de la app. Un
 * "javascript:" o un script inyectado no tiene el nonce y el navegador lo bloquea.
 *
 * - style-src 'unsafe-inline': Next, recharts y los style={...} de React ponen estilos en
 *   linea; los estilos no ejecutan codigo.
 * - img-src data: blob:: iconos embebidos de html5-qrcode y vistas previas de las imagenes
 *   que se suben (URL.createObjectURL).
 * - media-src/worker-src blob:: margen para el escaner de camara (html5-qrcode).
 * - frame-ancestors 'none': nadie puede enmarcar el panel (clickjacking).
 * - En desarrollo, React necesita eval para sus herramientas: 'unsafe-eval' solo ahi.
 */
export function construirCsp(nonce: string, desarrollo = false): string {
  const scriptSrc = ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'"];
  if (desarrollo) scriptSrc.push("'unsafe-eval'");

  return [
    "default-src 'self'",
    `script-src ${scriptSrc.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function cabecerasSeguridad(nonce: string, desarrollo = false): Record<string, string> {
  return {
    'Content-Security-Policy': construirCsp(nonce, desarrollo),
    // Para navegadores viejos que no entienden frame-ancestors.
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    // Solo tiene efecto sobre HTTPS (PRE/PRO detras de Cloudflare); en local se ignora.
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    // La camara solo la usa el escaner, desde el propio origen.
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
  };
}

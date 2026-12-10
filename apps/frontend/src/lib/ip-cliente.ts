// El navegador nunca habla con el backend: todo pasa por este BFF, que hace fetch desde el
// servidor. Sin reenviar la IP, el backend ve siempre la del contenedor del frontend y su rate
// limiting trata a toda la plataforma como un solo cliente (10 logins fallidos de cualquiera
// bloqueaban el login de todos).
//
// Cadena en PRE/PRO: Cloudflare -> cloudflared -> Caddy -> frontend -> backend. Cloudflare
// siempre fija CF-Connecting-IP (pisa la que mande el cliente), asi que es la fuente fiable.
// Sin Cloudflare (local) se usa el primer valor de X-Forwarded-For. El backend no publica
// puertos en el stack: solo el frontend llega a el, y por eso puede confiar en lo que se le
// manda aqui (trust proxy 1 en apps/backend/src/main.ts).

/** IP del cliente que origino la peticion, o null si no se conoce. */
export function ipCliente(headers: Headers): string | null {
  const cloudflare = headers.get('cf-connecting-ip')?.trim();
  if (cloudflare) {
    return cloudflare;
  }
  const primera = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return primera || null;
}

/** Cabecera X-Forwarded-For para las llamadas del BFF al backend (vacia si no hay IP). */
export function cabecerasIpCliente(ip: string | null | undefined): Record<string, string> {
  return ip ? { 'X-Forwarded-For': ip } : {};
}

// Defensa CSRF de las rutas del BFF que mutan (proxy y /api/auth/*). Las cookies de sesion
// son SameSite=Lax: no viajan desde otro sitio, pero si desde un subdominio hermano del
// mismo dominio registrable (p. ej. pre.* contra www.*), y Nest acepta form-urlencoded, asi
// que bastaba un <form> HTML sin JS para crear usuarios con la sesion de un admin (V-13).
//
// Host publico: la cadena es Cloudflare -> cloudflared -> Caddy -> frontend. cloudflared
// conserva el Host publico y Caddy tambien (y fija X-Forwarded-Host con el mismo valor), asi
// que se compara contra X-Forwarded-Host o, si no viene, contra Host. Un navegador no puede
// fijar ninguna de las dos en una peticion cross-site.

const METODOS_SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Lo unico que manda la app: JSON (api-client) y multipart (subida de imagenes). Un <form>
// de otro origen solo puede mandar form-urlencoded, multipart o text/plain.
const TIPOS_PERMITIDOS = new Set(['application/json', 'multipart/form-data']);

export interface RechazoPeticion {
  status: 403 | 415;
  message: string;
}

function hostPublico(headers: Headers): string | null {
  const host = headers.get('x-forwarded-host')?.split(',')[0]?.trim() || headers.get('host')?.trim();
  return host ? host.toLowerCase() : null;
}

function hostDeOrigin(origin: string): string | null {
  try {
    return new URL(origin).host.toLowerCase();
  } catch {
    // "null" (iframes sandbox, redirecciones opacas) o basura: no se puede atribuir.
    return null;
  }
}

/**
 * Motivo para rechazar una peticion que muta, o null si puede seguir. Si el navegador manda
 * Sec-Fetch-Site u Origin, deben indicar el mismo origen; si no los manda (curl, clientes
 * sin navegador) no hay sesion ajena que robar y se deja pasar. El Content-Type, si viene,
 * debe ser JSON o multipart; sin Content-Type el proxy ya reenvia como JSON.
 */
export function rechazoPeticionMutante(method: string, headers: Headers): RechazoPeticion | null {
  if (METODOS_SEGUROS.has(method.toUpperCase())) {
    return null;
  }

  const secFetchSite = headers.get('sec-fetch-site');
  if (secFetchSite !== null && secFetchSite !== 'same-origin') {
    return { status: 403, message: 'Origen de la peticion no permitido' };
  }

  const origin = headers.get('origin');
  if (origin !== null) {
    const esperado = hostPublico(headers);
    if (!esperado || hostDeOrigin(origin) !== esperado) {
      return { status: 403, message: 'Origen de la peticion no permitido' };
    }
  }

  const contentType = headers.get('content-type');
  if (contentType !== null) {
    const tipo = contentType.split(';')[0].trim().toLowerCase();
    if (!TIPOS_PERMITIDOS.has(tipo)) {
      return { status: 415, message: 'Tipo de contenido no soportado' };
    }
  }

  return null;
}

import { cabecerasIpCliente } from '@/lib/ip-cliente';

interface LoginResponseBody {
  accessToken: string;
  refreshToken: string;
  usuario: { id: string; nombre: string; email: string; rol: string };
}

function backendUrl(): string {
  return process.env.BACKEND_URL ?? 'http://localhost:3001';
}

export async function loginContraBackend(
  email: string,
  password: string,
  ip?: string | null,
): Promise<{ ok: true; body: LoginResponseBody } | { ok: false; status: number; mensaje: string }> {
  const response = await fetch(`${backendUrl()}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...cabecerasIpCliente(ip) },
    body: JSON.stringify({ email, password }),
    cache: 'no-store',
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    return { ok: false, status: response.status, mensaje: body?.message ?? 'Credenciales invalidas' };
  }

  return { ok: true, body: await response.json() };
}

/** Pide un access token nuevo al backend usando el refresh token. Devuelve null si el refresh ya no es valido. */
export async function refrescarAccessToken(refreshToken: string, ip?: string | null): Promise<string | null> {
  const response = await fetch(`${backendUrl()}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...cabecerasIpCliente(ip) },
    body: JSON.stringify({ refreshToken }),
    cache: 'no-store',
  });

  if (!response.ok) {
    return null;
  }

  const body = (await response.json()) as { accessToken: string };
  return body.accessToken;
}

/**
 * Revoca en el backend todas las sesiones del usuario (POST /auth/logout incrementa su
 * tokenVersion). Si el access ya caduco, lo renueva con el refresh y reintenta: el caso
 * tipico es cerrar sesion tras un rato sin actividad. Best-effort: si nada funciona, el
 * llamador igual borra las cookies.
 */
export async function cerrarSesionEnBackend(
  accessToken?: string,
  refreshToken?: string,
  ip?: string | null,
): Promise<void> {
  const logout = (token: string) =>
    fetch(`${backendUrl()}/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, ...cabecerasIpCliente(ip) },
      cache: 'no-store',
    });

  const response = accessToken ? await logout(accessToken) : null;
  if (response?.ok || !refreshToken) {
    return;
  }

  const nuevoAccessToken = await refrescarAccessToken(refreshToken, ip);
  if (nuevoAccessToken) {
    await logout(nuevoAccessToken);
  }
}

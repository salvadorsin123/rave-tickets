import { describe, expect, it } from 'vitest';
import nextConfig from './next.config.mjs';

/** Cabeceras que Next aplicaria a una ruta concreta (solo patrones fijos o con :path*). */
async function cabecerasPara(ruta) {
  const reglas = await nextConfig.headers();
  const cabeceras = {};
  for (const regla of reglas) {
    const prefijo = regla.source.replace('/:path*', '');
    if (ruta === prefijo || ruta.startsWith(`${prefijo}/`)) {
      for (const { key, value } of regla.headers) cabeceras[key] = value;
    }
  }
  return cabeceras;
}

describe('next.config headers() de /api/*', () => {
  it.each(['/api/health', '/api/proxy/boletos/1/pdf', '/api/proxy/eventos/1/logo', '/api/auth/login'])(
    '%s lleva nosniff, X-Frame-Options y Referrer-Policy',
    async (ruta) => {
      expect(await cabecerasPara(ruta)).toEqual({
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'same-origin',
      });
    },
  );

  it('no fija CSP, Content-Type ni Content-Disposition (los decide cada ruta)', async () => {
    const cabeceras = await cabecerasPara('/api/proxy/boletos/1/pdf');
    expect(cabeceras).not.toHaveProperty('Content-Security-Policy');
    expect(cabeceras).not.toHaveProperty('Content-Type');
    expect(cabeceras).not.toHaveProperty('Content-Disposition');
  });

  it('no aplica a las paginas (esas las cubre middleware.ts)', async () => {
    expect(await cabecerasPara('/login')).toEqual({});
  });
});

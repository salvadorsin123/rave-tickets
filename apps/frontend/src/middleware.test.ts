import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { ACCESS_COOKIE } from '@/lib/auth-cookies';
import { middleware } from './middleware';

// Solo se decodifica (el middleware no verifica la firma), asi que basta con un JWT bien formado.
function tokenCon(rol: string): string {
  const b64 = (objeto: object) => Buffer.from(JSON.stringify(objeto)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', rol, exp: 9999999999, iat: 0 })}.firma`;
}

/** Sigue las redirecciones del middleware y devuelve la ruta donde termina (o falla si hay un ciclo). */
function destinoFinal(ruta: string, rol: string): string {
  let actual = ruta;
  for (let saltos = 0; saltos < 5; saltos++) {
    const peticion = new NextRequest(new URL(actual, 'http://localhost:3000'), {
      headers: { cookie: `${ACCESS_COOKIE}=${tokenCon(rol)}` },
    });
    const destino = middleware(peticion).headers.get('location');
    if (!destino) return actual;
    actual = new URL(destino).pathname;
  }
  throw new Error(`ciclo de redirecciones desde ${ruta}`);
}

// S0: llega el rol creador (sin panel propio todavia) y en S1 llegaran otros. Un rol que el
// frontend no conoce como admin no entra al panel ni queda en un ciclo: termina en /escanear.
describe('middleware con roles que no son admin', () => {
  it.each(['creador', 'rol-que-no-existe'])('%s no entra a rutas de admin ni de super admin', (rol) => {
    for (const ruta of ['/dashboard', '/eventos', '/ventas', '/boletos', '/auditoria', '/administradores', '/']) {
      expect(destinoFinal(ruta, rol)).toBe('/escanear');
    }
  });

  it('el admin sigue entrando a su panel', () => {
    expect(destinoFinal('/eventos', 'admin')).toBe('/eventos');
    expect(destinoFinal('/', 'admin')).toBe('/dashboard');
  });
});

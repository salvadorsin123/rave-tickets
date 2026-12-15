import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as loginPost } from '@/app/api/auth/login/route';
import { POST as logoutPost } from '@/app/api/auth/logout/route';
import { GET, POST } from './route';

const ctx = { params: Promise.resolve({ path: ['usuarios', 'escaneadores'] }) };

function peticion(url: string, init: { method: string; headers: Record<string, string>; body?: string }) {
  return new NextRequest(url, init);
}

describe('BFF: peticiones que mutan desde otro origen (V-13)', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: true }, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('el PoC original (Origin ajeno + form-urlencoded) no llega al backend', async () => {
    const res = await POST(
      peticion('http://localhost:3000/api/proxy/usuarios/escaneadores', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'https://atacante.example',
          'sec-fetch-site': 'cross-site',
          cookie: 'rave_at=token',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: 'nombre=CSRF+PoC&email=csrf-poc%40rave.local&password=CsrfPoc123',
      }),
      ctx,
    );

    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('un form de un subdominio hermano (same-site, sin Sec-Fetch-Site) tambien se rechaza', async () => {
    const res = await POST(
      peticion('https://www.in-fluence.party/api/proxy/usuarios/escaneadores', {
        method: 'POST',
        headers: {
          host: 'www.in-fluence.party',
          origin: 'https://pre.in-fluence.party',
          'content-type': 'multipart/form-data; boundary=x',
        },
        body: '--x--',
      }),
      ctx,
    );

    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('form-urlencoded desde el mismo origen responde 415 y no se reenvia', async () => {
    const res = await POST(
      peticion('http://localhost:3000/api/proxy/usuarios/escaneadores', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: 'nombre=x',
      }),
      ctx,
    );

    expect(res.status).toBe(415);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('el JSON del propio panel se sigue reenviando', async () => {
    const res = await POST(
      peticion('http://localhost:3000/api/proxy/usuarios/escaneadores', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: '{"nombre":"x"}',
      }),
      ctx,
    );

    expect(res.status).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('los GET no se filtran (imagenes, descargas, navegacion)', async () => {
    const res = await GET(
      peticion('http://localhost:3000/api/proxy/usuarios/escaneadores', {
        method: 'GET',
        headers: { host: 'localhost:3000', 'sec-fetch-site': 'cross-site' },
      }),
      ctx,
    );

    expect(res.status).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('login y logout rechazan peticiones de otro origen sin llamar al backend', async () => {
    const cabeceras = {
      host: 'localhost:3000',
      origin: 'https://atacante.example',
      'sec-fetch-site': 'cross-site',
      'content-type': 'text/plain',
    };
    const login = await loginPost(
      peticion('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: cabeceras,
        body: '{"email":"atacante@rave.local","password":"x"}',
      }),
    );
    const logout = await logoutPost(
      peticion('http://localhost:3000/api/auth/logout', { method: 'POST', headers: cabeceras }),
    );

    expect(login.status).toBe(403);
    expect(logout.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('login con text/plain desde el mismo origen responde 415', async () => {
    const login = await loginPost(
      peticion('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'content-type': 'text/plain' },
        body: '{"email":"a@rave.local","password":"x"}',
      }),
    );

    expect(login.status).toBe(415);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

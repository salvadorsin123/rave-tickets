import { afterEach, describe, expect, it, vi } from 'vitest';
import { cerrarSesionEnBackend } from './backend-auth';

describe('cerrarSesionEnBackend', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reenvia la IP del cliente en el logout y en el refresh de reintento', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ accessToken: 'access-nuevo' }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    await cerrarSesionEnBackend('access-caducado', 'refresh', '203.0.113.7');

    // Sin la IP, estas llamadas contaban en el bucket de rate limiting del contenedor del BFF.
    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [, init] of fetchMock.mock.calls) {
      expect((init as RequestInit).headers).toMatchObject({ 'X-Forwarded-For': '203.0.113.7' });
    }
  });
});

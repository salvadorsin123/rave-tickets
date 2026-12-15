import { describe, expect, it } from 'vitest';
import { rechazoPeticionMutante } from './peticion-mismo-origen';

function cabeceras(valores: Record<string, string>): Headers {
  return new Headers(valores);
}

describe('rechazoPeticionMutante', () => {
  it('no filtra los metodos seguros, vengan de donde vengan', () => {
    for (const metodo of ['GET', 'HEAD', 'OPTIONS']) {
      expect(
        rechazoPeticionMutante(metodo, cabeceras({ origin: 'https://atacante.example', 'sec-fetch-site': 'cross-site' })),
      ).toBeNull();
    }
  });

  it.each(['cross-site', 'same-site', 'none'])('rechaza Sec-Fetch-Site=%s en un POST', (valor) => {
    expect(rechazoPeticionMutante('POST', cabeceras({ host: 'localhost:3000', 'sec-fetch-site': valor }))).toEqual(
      expect.objectContaining({ status: 403 }),
    );
  });

  it.each(['PUT', 'PATCH', 'DELETE'])('%s con Origin de un subdominio hermano -> 403', (metodo) => {
    const h = cabeceras({ host: 'www.in-fluence.party', origin: 'https://pre.in-fluence.party' });
    expect(rechazoPeticionMutante(metodo, h)?.status).toBe(403);
  });

  it('rechaza Origin "null" o ilegible', () => {
    expect(rechazoPeticionMutante('POST', cabeceras({ host: 'localhost:3000', origin: 'null' }))?.status).toBe(403);
  });

  it('compara contra X-Forwarded-Host si viene (Caddy lo fija con el Host publico)', () => {
    const h = cabeceras({
      host: 'frontend-azul:3000',
      'x-forwarded-host': 'www.in-fluence.party',
      origin: 'https://www.in-fluence.party',
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
    });
    expect(rechazoPeticionMutante('POST', h)).toBeNull();
  });

  it('acepta el mismo origen aunque difiera en mayusculas o puerto por defecto', () => {
    const h = cabeceras({ host: 'WWW.in-fluence.party', origin: 'https://www.in-fluence.party:443' });
    expect(rechazoPeticionMutante('POST', h)).toBeNull();
  });

  it('sin Origin ni Sec-Fetch-Site (curl, clientes sin navegador) deja pasar', () => {
    expect(rechazoPeticionMutante('POST', cabeceras({ 'content-type': 'application/json' }))).toBeNull();
  });

  it.each(['application/x-www-form-urlencoded', 'text/plain;charset=UTF-8', 'application/xml'])(
    'Content-Type %s -> 415',
    (tipo) => {
      const h = cabeceras({ host: 'localhost:3000', origin: 'http://localhost:3000', 'content-type': tipo });
      expect(rechazoPeticionMutante('POST', h)?.status).toBe(415);
    },
  );

  it.each(['application/json', 'Application/JSON; charset=utf-8', 'multipart/form-data; boundary=----x'])(
    'Content-Type %s se reenvia',
    (tipo) => {
      const h = cabeceras({ host: 'localhost:3000', origin: 'http://localhost:3000', 'content-type': tipo });
      expect(rechazoPeticionMutante('PATCH', h)).toBeNull();
    },
  );

  it('sin Content-Type (PATCH/DELETE sin cuerpo) deja pasar', () => {
    expect(rechazoPeticionMutante('PATCH', cabeceras({ 'sec-fetch-site': 'same-origin' }))).toBeNull();
  });
});

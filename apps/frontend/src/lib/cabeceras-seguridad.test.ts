import { describe, expect, it } from 'vitest';
import { cabecerasSeguridad, construirCsp } from './cabeceras-seguridad';

/** Directivas de la CSP como mapa nombre -> valores. */
function directivas(csp: string): Record<string, string[]> {
  return Object.fromEntries(
    csp.split(';').map((d) => {
      const [nombre, ...valores] = d.trim().split(/\s+/);
      return [nombre, valores];
    }),
  );
}

describe('construirCsp', () => {
  it('solo deja ejecutar scripts con el nonce de la respuesta', () => {
    const d = directivas(construirCsp('abc123'));
    expect(d['script-src']).toEqual(["'self'", "'nonce-abc123'", "'strict-dynamic'"]);
    expect(d['script-src']).not.toContain("'unsafe-inline'");
    expect(d['script-src']).not.toContain("'unsafe-eval'");
  });

  it('prohibe enmarcar el panel, plugins y cambiar la base o el destino de formularios', () => {
    const d = directivas(construirCsp('n'));
    expect(d['frame-ancestors']).toEqual(["'none'"]);
    expect(d['object-src']).toEqual(["'none'"]);
    expect(d['base-uri']).toEqual(["'self'"]);
    expect(d['form-action']).toEqual(["'self'"]);
    expect(d['default-src']).toEqual(["'self'"]);
    expect(d['connect-src']).toEqual(["'self'"]);
  });

  it('permite las imagenes data:/blob: que usan el escaner y las vistas previas', () => {
    expect(directivas(construirCsp('n'))['img-src']).toEqual(["'self'", 'data:', 'blob:']);
  });

  it("agrega 'unsafe-eval' solo en desarrollo", () => {
    expect(directivas(construirCsp('n', true))['script-src']).toContain("'unsafe-eval'");
  });
});

describe('cabecerasSeguridad', () => {
  it('incluye la CSP con el nonce y el resto de cabeceras', () => {
    const cabeceras = cabecerasSeguridad('xyz');
    expect(cabeceras['Content-Security-Policy']).toContain("'nonce-xyz'");
    expect(cabeceras).toMatchObject({
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    });
    expect(cabeceras['Permissions-Policy']).toContain('camera=(self)');
  });
});

import { describe, expect, it } from 'vitest';
import { rutaInternaSegura } from './ruta-interna';

const DEFECTO = '/dashboard';

describe('rutaInternaSegura', () => {
  it.each(['/dashboard', '/eventos/123', '/boletos?eventoId=abc'])('acepta la ruta interna %s', (ruta) => {
    expect(rutaInternaSegura(ruta, '/escanear')).toBe(ruta);
  });

  it.each([
    ["javascript:alert('xss')"],
    ['JavaScript:alert(1)'],
    ['https://evil.example'],
    ['//evil.example'],
    ['/\\evil.example'],
    ['/\t/evil.example'],
    ['/\n/evil.example'],
    [' /dashboard'],
    ['dashboard'],
    ['data:text/html,<script>alert(1)</script>'],
  ])('rechaza %j y usa el destino por defecto', (ruta) => {
    expect(rutaInternaSegura(ruta, DEFECTO)).toBe(DEFECTO);
  });

  it.each([[''], [null], [undefined]])('sin redirect (%j) usa el destino por defecto', (ruta) => {
    expect(rutaInternaSegura(ruta, DEFECTO)).toBe(DEFECTO);
  });
});

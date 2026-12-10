import { describe, expect, it } from 'vitest';
import { cabecerasIpCliente, ipCliente } from './ip-cliente';

describe('ipCliente', () => {
  it('prefiere CF-Connecting-IP, que fija Cloudflare', () => {
    const headers = new Headers({ 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.1, 172.18.0.3' });
    expect(ipCliente(headers)).toBe('203.0.113.7');
  });

  it('sin Cloudflare usa el primer valor de X-Forwarded-For', () => {
    expect(ipCliente(new Headers({ 'x-forwarded-for': ' 198.51.100.1 , 172.18.0.3' }))).toBe('198.51.100.1');
  });

  it('devuelve null si no hay ninguna cabecera util', () => {
    expect(ipCliente(new Headers())).toBeNull();
    expect(ipCliente(new Headers({ 'cf-connecting-ip': ' ', 'x-forwarded-for': '' }))).toBeNull();
  });
});

describe('cabecerasIpCliente', () => {
  it('reenvia la IP como X-Forwarded-For', () => {
    expect(cabecerasIpCliente('203.0.113.7')).toEqual({ 'X-Forwarded-For': '203.0.113.7' });
  });

  it('no manda nada si no hay IP', () => {
    expect(cabecerasIpCliente(null)).toEqual({});
  });
});

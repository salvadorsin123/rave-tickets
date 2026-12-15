export function formatoMoneda(valor: number | null): string {
  if (valor == null) return '—';
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(valor);
}

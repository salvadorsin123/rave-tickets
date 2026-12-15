/** Regenerar el PDF emite un token nuevo: avisa que el QR anterior deja de valer. */
export function confirmarRegenerarPdf(folio: string): boolean {
  return confirm(
    `¿Regenerar el PDF del boleto ${folio}?\n\n` +
      'Se generará un código QR nuevo y el QR anterior dejará de ser válido en la puerta. ' +
      'Si el comprador ya tiene un PDF anterior, tendrás que entregarle el nuevo.',
  );
}

import { Transform } from 'class-transformer';

/**
 * Forma canonica de un email: sin espacios alrededor, NFKC y en minusculas. Sin esto, "A@x" y
 * "a@x" eran cuentas distintas (V-30). NFKC va ANTES de minusculas porque puede producir
 * mayusculas (la A de ancho completo U+FF21 -> "A", U+210C -> "H"); al reves, U+210C quedaria "H"
 * (no tiene minuscula propia y NFKC lo convierte despues).
 * findByEmail busca con igualdad exacta sobre este valor (nada de ILIKE: "%" y "_" son
 * validos en un email y harian de comodin, V-31).
 */
export function normalizarEmail(email: string): string {
  return email.trim().normalize('NFKC').toLowerCase();
}

/** Normaliza el email de entrada antes de validarlo; ver normalizarEmail. */
export const NormalizarEmail = (): PropertyDecorator =>
  Transform(({ value }) => (typeof value === 'string' ? normalizarEmail(value) : value));

/**
 * Parte local solo ASCII: rechaza homoglifos que NFKC no reduce a ASCII (p. ej. "ADM" + U+0130
 * + "N@", que en minusculas queda "i" + U+0307, o la "a" cirilica). El resto de opciones, las de
 * siempre de @IsEmail.
 */
export const EMAIL_ASCII = { allow_utf8_local_part: false } as const;

/**
 * El dominio tambien en ASCII (V-32): @IsEmail acepta Unicode en el dominio, y "admin@r" + "a"
 * cirilica + "ve.local" se ve igual que la cuenta real en la UI. Va como @IsAscii() junto a
 * @IsEmail(EMAIL_ASCII), y se evalua ya normalizado (NFKC reduce a ASCII lo que tiene equivalente).
 */
export const MENSAJE_EMAIL_ASCII = {
  message: 'email solo admite caracteres ASCII (sin acentos ni letras de otros alfabetos)',
} as const;

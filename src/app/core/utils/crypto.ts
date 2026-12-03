const PBKDF2_ITERATIONS = 100_000;

const toHex = (bytes: Uint8Array) => Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');

/**
 * Bytes aleatorios criptográficamente seguros. `crypto.getRandomValues` existe en todos los navegadores y
 * WebViews, también fuera de contextos seguros (a diferencia de `crypto.randomUUID` y `crypto.subtle`).
 */
function randomBytes(byteCount: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(byteCount));
}

/** `crypto.randomUUID` solo existe en contextos seguros (https/localhost); fuera de ellos se arma un UUID v4. */
export function uuid(): string {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = randomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // versión 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variante RFC 4122
  const hex = toHex(bytes);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Texto hexadecimal aleatorio de `byteCount` bytes (2 caracteres por byte). */
export function randomHex(byteCount: number): string {
  return toHex(randomBytes(byteCount));
}

/** Sal aleatoria (16 bytes en hexadecimal), distinta por usuario. */
export function randomSalt(): string {
  return randomHex(16);
}

/**
 * Hash lento (PBKDF2-SHA256) de la contraseña con sal, para validar el login sin conexión.
 * Sin SubtleCrypto (solo ocurre al abrir la app por http desde una IP, no en el celular ni en localhost)
 * cae a un hash simple que NO es seguro: solo sirve para pruebas en desarrollo.
 */
export async function hashPassword(password: string, salt: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: PBKDF2_ITERATIONS }, key, 256);
    return toHex(new Uint8Array(bits));
  }
  let h = 0x811c9dc5;
  for (const char of `${salt}:${password}`) {
    h ^= char.charCodeAt(0);
    h = Math.imul(h, 0x01000193);
  }
  return 'fnv-' + (h >>> 0).toString(16);
}

export const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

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
 * SHA-1 en hexadecimal.
 *
 * NO es para guardar contraseñas: el backend de FullSuit espera `sha1(contraseña)` en `POST /auth/login` (así
 * lo envían todos sus clientes: el front web y la app Flutter) y lo compara contra un bcrypt de ese valor.
 * Usa SubtleCrypto cuando existe; si no (abriendo la app por http desde una IP en desarrollo) usa una
 * implementación propia, porque el login no puede depender de que exista.
 */
export async function sha1Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    return toHex(new Uint8Array(await crypto.subtle.digest('SHA-1', data)));
  }
  return sha1Fallback(data);
}

function sha1Fallback(data: Uint8Array): string {
  const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const bitLength = data.length * 8;
  // Relleno: un bit 1, ceros y la longitud original en 64 bits, hasta completar bloques de 64 bytes.
  const paddedLength = (((data.length + 8) >> 6) + 1) << 6;
  const padded = new Uint8Array(paddedLength);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000));
  view.setUint32(paddedLength - 4, bitLength >>> 0);

  const words = new Uint32Array(80);
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i++) {
      words[i] = view.getUint32(offset + i * 4);
    }
    for (let i = 16; i < 80; i++) {
      const x = words[i - 3] ^ words[i - 8] ^ words[i - 14] ^ words[i - 16];
      words[i] = (x << 1) | (x >>> 31);
    }
    let [a, b, c, d, e] = state;
    for (let i = 0; i < 80; i++) {
      let f: number;
      let k: number;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const next = (((a << 5) | (a >>> 27)) + f + e + k + words[i]) >>> 0;
      e = d;
      d = c;
      c = ((b << 30) | (b >>> 2)) >>> 0;
      b = a;
      a = next;
    }
    state[0] = (state[0] + a) >>> 0;
    state[1] = (state[1] + b) >>> 0;
    state[2] = (state[2] + c) >>> 0;
    state[3] = (state[3] + d) >>> 0;
    state[4] = (state[4] + e) >>> 0;
  }
  return state.map(word => word.toString(16).padStart(8, '0')).join('');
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

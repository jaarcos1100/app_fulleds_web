import { encodeLines, EscposPart, encodeText, toBase64, wrapText } from './escpos';

/** Busca una secuencia de bytes dentro de otra. */
const indexOf = (bytes: Uint8Array, pattern: number[]): number => {
  for (let i = 0; i <= bytes.length - pattern.length; i++) {
    if (pattern.every((value, j) => bytes[i + j] === value)) {
      return i;
    }
  }
  return -1;
};
const ascii = (text: string) => Array.from(text).map(char => char.charCodeAt(0));
/** Todos los bytes de las partes, sin los QR. */
const bytesOf = (parts: EscposPart[]): Uint8Array =>
  Uint8Array.from(parts.flatMap(part => ('data' in part ? Array.from(part.data) : [])));

describe('wrapText', () => {
  it('parte por palabras al ancho del papel', () => {
    expect(wrapText('Cliente TRANSPORTES DEL SUR SAS', 16)).toEqual(['Cliente', 'TRANSPORTES DEL', 'SUR SAS']);
  });

  it('una palabra más larga que el renglón se corta', () => {
    expect(wrapText('https://f.co/factura/1234567890', 12)).toEqual(['https://f.co', '/factura/123', '4567890']);
  });

  it('un texto vacío es un renglón en blanco', () => {
    expect(wrapText('', 32)).toEqual(['']);
    expect(wrapText('   ', 32)).toEqual(['']);
  });
});

describe('encodeText', () => {
  it('siempre sin tildes: se lee en cualquier impresora', () => {
    expect(encodeText('Canción año ÁÉÍÓÚ ü')).toEqual(ascii('Cancion ano AEIOU u'));
  });

  it('lo que no tiene una versión sin tilde sale como "?"', () => {
    expect(encodeText('¿€')).toEqual(ascii('??'));
    expect(encodeText('Ok')).toEqual(ascii('Ok'));
  });
});

describe('encodeLines', () => {
  it('empieza reiniciando la impresora y apagando el modo chino, sin elegir tabla de caracteres', () => {
    const bytes = bytesOf(encodeLines([{ text: 'Hola', align: 'left' }], 58));

    expect(Array.from(bytes.slice(0, 4))).toEqual([0x1b, 0x40, 0x1c, 0x2e]);
    expect(indexOf(bytes, [0x1b, 0x74])).toBe(-1);
    expect(Array.from(bytes.slice(-4))).toEqual([0x1d, 0x56, 0x42, 0x00]);
    expect(indexOf(bytes, [...ascii('Hola'), 0x0a])).toBeGreaterThan(0);
  });

  it('el texto con tildes sale sin ellas', () => {
    expect(indexOf(bytesOf(encodeLines([{ text: 'Resolución', align: 'left' }], 58)), [...ascii('Resolucion'), 0x0a]))
      .toBeGreaterThan(0);
  });

  it('alinea al centro o a la izquierda según la línea', () => {
    const bytes = bytesOf(encodeLines([{ text: 'A', align: 'center' }, { text: 'B', align: 'left' }], 58));

    expect(indexOf(bytes, [0x1b, 0x61, 0x01, ...ascii('A')])).toBeGreaterThan(0);
    expect(indexOf(bytes, [0x1b, 0x61, 0x00, ...ascii('B')])).toBeGreaterThan(0);
  });

  it('la letra grande es doble alto y negrita, y vuelve a la normal después', () => {
    const bytes = bytesOf(encodeLines([{ text: 'Total', align: 'left', big: true }], 80));

    expect(indexOf(bytes, [0x1d, 0x21, 0x01, 0x1b, 0x45, 0x01, ...ascii('Total'), 0x0a, 0x1d, 0x21, 0x00, 0x1b, 0x45, 0x00]))
      .toBeGreaterThan(0);
  });

  it('parte las líneas a 32 caracteres en 58 mm y a 48 en 80 mm', () => {
    const text = 'x'.repeat(40);

    expect(indexOf(bytesOf(encodeLines([{ text, align: 'left' }], 58)), [...ascii('x'.repeat(32)), 0x0a])).toBeGreaterThan(0);
    expect(indexOf(bytesOf(encodeLines([{ text, align: 'left' }], 80)), [...ascii('x'.repeat(40)), 0x0a])).toBeGreaterThan(0);
  });

  it('una línea con QR va como parte aparte (el plugin la dibuja como imagen), centrada y al ancho del papel', () => {
    const parts = encodeLines([
      { text: 'Antes', align: 'left' }, { text: '[ QR de la factura ]', align: 'center', qr: 'https://f.co/1' }, { text: 'Después', align: 'left' }
    ], 80);

    expect(parts).toHaveLength(3);
    expect(parts[1]).toEqual({ qr: 'https://f.co/1', width: 288 });
    const before = (parts[0] as { data: Uint8Array }).data;
    expect(Array.from(before.slice(-3))).toEqual([0x1b, 0x61, 0x01]);
    expect(indexOf(bytesOf(parts), ascii('[ QR'))).toBe(-1);
    expect(encodeLines([{ text: '', align: 'center', qr: 'x' }], 58)[1]).toEqual({ qr: 'x', width: 200 });
  });
});

describe('toBase64', () => {
  it('pasa los bytes a base64', () => {
    expect(toBase64(Uint8Array.from([0x1b, 0x40, 0xa4]))).toBe('G0Ck');
  });
});

import { ReceiptLine } from '../models/receipt';

/** Ancho del papel de la impresora térmica, en milímetros. */
export type PaperWidth = 58 | 80;

/** Caracteres por línea con la letra normal (fuente A) de las impresoras ESC/POS. */
export const COLUMNS: Record<PaperWidth, number> = { 58: 32, 80: 48 };

/** Ancho del QR en puntos: el papel de 58 mm tiene 384 puntos y el de 80 mm, 576. */
export const QR_WIDTH: Record<PaperWidth, number> = { 58: 200, 80: 288 };

const ESC = 0x1b;
const GS = 0x1d;
const FS = 0x1c;
const LF = 0x0a;

/**
 * Un carácter para la impresora, siempre sin tildes (á → a, ñ → n): las tablas de caracteres con tildes cambian entre
 * marcas y en la MTP-II ninguna funcionó (salían caracteres chinos), así que se decidió imprimir sin tildes. Lo que aun así
 * no es ASCII sale como "?".
 */
function charCode(char: string): number {
  const code = char.charCodeAt(0);
  if (code >= 0x20 && code <= 0x7e) {
    return code;
  }
  const plain = char.normalize('NFD').replace(/[̀-ͯ]/g, '');
  const plainCode = plain.charCodeAt(0);
  return plain.length === 1 && plainCode >= 0x20 && plainCode <= 0x7e ? plainCode : 0x3f;
}

/** Texto a bytes de la impresora (un byte por carácter, sin tildes). Saltos de línea y tabulaciones pasan a espacio. */
export function encodeText(text: string): number[] {
  return Array.from(text.replace(/[\r\n\t]/g, ' ')).map(charCode);
}

/**
 * Parte un texto en renglones de `width` caracteres, por palabras; una palabra más larga que el renglón se corta. Un texto
 * vacío es un renglón en blanco.
 */
export function wrapText(text: string, width: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return [''];
  }
  const rows: string[] = [];
  let row = '';
  for (let word of words) {
    while (word.length > width) {
      if (row) {
        rows.push(row);
        row = '';
      }
      rows.push(word.slice(0, width));
      word = word.slice(width);
    }
    if (!word) {
      continue;
    }
    if (!row) {
      row = word;
    } else if (row.length + 1 + word.length <= width) {
      row += ' ' + word;
    } else {
      rows.push(row);
      row = word;
    }
  }
  if (row) {
    rows.push(row);
  }
  return rows;
}

/**
 * Lo que se manda a la impresora, por partes: bytes ESC/POS, o un QR que el plugin dibuja como imagen (muchas impresoras
 * baratas no traen el comando de QR: la MTP-II imprimía un "2" en su lugar).
 */
export type EscposPart = { data: Uint8Array } | { qr: string; width: number };

/**
 * Las líneas de un recibo (las mismas de la vista previa) en comandos ESC/POS para una impresora térmica:
 *  - al empezar apaga el modo chino (de fábrica en muchas impresoras baratas);
 *  - el texto va sin tildes;
 *  - cada línea se parte a lo ancho del papel y se alinea como dice (izquierda o centro);
 *  - la letra grande es doble alto y negrita (sin doble ancho, para que el total no se parta en 58 mm);
 *  - una línea con `qr` va como QR (imagen) centrado;
 *  - al final avanza el papel y corta (si la impresora tiene cortador; si no, lo ignora).
 */
export function encodeLines(lines: ReceiptLine[], paper: PaperWidth): EscposPart[] {
  const columns = COLUMNS[paper];
  const parts: EscposPart[] = [];
  let out: number[] = [ESC, 0x40, FS, 0x2e];
  for (const line of lines) {
    out.push(ESC, 0x61, line.align === 'center' || line.qr ? 0x01 : 0x00);
    if (line.qr) {
      parts.push({ data: Uint8Array.from(out) }, { qr: line.qr, width: QR_WIDTH[paper] });
      out = [LF];
      continue;
    }
    if (line.big) {
      out.push(GS, 0x21, 0x01, ESC, 0x45, 0x01);
    }
    for (const row of wrapText(line.text, columns)) {
      out.push(...encodeText(row), LF);
    }
    if (line.big) {
      out.push(GS, 0x21, 0x00, ESC, 0x45, 0x00);
    }
  }
  out.push(ESC, 0x61, 0x00, LF, LF, LF, LF, GS, 0x56, 0x42, 0x00);
  parts.push({ data: Uint8Array.from(out) });
  return parts;
}

/** Bytes a base64, para pasarlos al plugin nativo. */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

import qrcode from 'qrcode-generator';

/** QR listo para pintar como SVG: `size` módulos por lado (sin margen) y un trazo con todos los módulos oscuros. */
export interface QrDrawing {
  size: number;
  path: string;
}

/**
 * Arma el QR de un texto (la página de la factura) para mostrarlo en pantalla. Nivel de corrección M, como el que imprime la
 * impresora Bluetooth, y versión automática según el largo. Devuelve undefined si el texto no cabe en un QR.
 */
export function qrDrawing(text: string): QrDrawing | undefined {
  if (!text) {
    return undefined;
  }
  try {
    const qr = qrcode(0, 'M');
    qr.addData(text, 'Byte');
    qr.make();
    const size = qr.getModuleCount();
    let path = '';
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        if (qr.isDark(row, col)) {
          path += `M${col} ${row}h1v1h-1z`;
        }
      }
    }
    return { size, path };
  } catch {
    return undefined;
  }
}

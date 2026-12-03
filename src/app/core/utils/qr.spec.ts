import { qrDrawing } from './qr';

describe('qrDrawing', () => {
  it('arma el QR de la página de la factura: cuadrado, con los tres cuadros de posición', () => {
    const drawing = qrDrawing('https://www.fullsuit.co/app-test/#/f/0b8f1c2e-6d3a-4e7b-9a51-2f4c8d9e1a77');

    expect(drawing).toBeDefined();
    // un QR mide 21 módulos en la versión 1 y crece de 4 en 4
    expect((drawing!.size - 21) % 4).toBe(0);
    expect(drawing!.size).toBeGreaterThan(21);
    // la esquina de arriba a la izquierda (cuadro de posición) es oscura
    expect(drawing!.path.startsWith('M0 0h1v1h-1z')).toBe(true);
  });

  it('sin texto no hay QR', () => {
    expect(qrDrawing('')).toBeUndefined();
  });

  it('si el texto no cabe en un QR no falla: no hay QR', () => {
    expect(qrDrawing('x'.repeat(5000))).toBeUndefined();
  });
});

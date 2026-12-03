import { setup, textOf } from '../../../testing/component-test';
import { ReceiptPreviewDialogComponent } from './receipt-preview-dialog.component';

describe('ReceiptPreviewDialogComponent', () => {
  it('pinta los renglones del recibo y dibuja el QR de la factura en vez de su texto', () => {
    const { fixture } = setup(ReceiptPreviewDialogComponent);
    const component = fixture.componentInstance;
    component.lines = [
      { text: 'GRACIAS POR SU COMPRA', align: 'center' },
      { text: '[ QR de la factura ]', align: 'center', qr: 'https://www.fullsuit.co/app-test/#/f/uuid-15' }
    ];
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(textOf(el)).toContain('GRACIAS POR SU COMPRA');
    expect(textOf(el)).not.toContain('[ QR de la factura ]');
    expect(el.querySelector('svg.qr path')?.getAttribute('d')).toMatch(/^M0 0h1v1h-1z/);
  });

  it('sin QR no dibuja nada', () => {
    const { fixture } = setup(ReceiptPreviewDialogComponent);
    const component = fixture.componentInstance;
    component.lines = [{ text: 'GRACIAS POR SU COMPRA', align: 'center' }];
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('svg.qr')).toBeNull();
  });
});

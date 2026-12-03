import { Component, Input, inject } from '@angular/core';
import { ModalController } from '@ionic/angular';
import { ReceiptLine } from '../../core/models/receipt';
import { QrDrawing, qrDrawing } from '../../core/utils/qr';

/** Un renglón del recibo listo para pintar: el del QR trae el dibujo (si el texto no cabe en un QR, se deja el texto). */
interface PreviewLine extends ReceiptLine {
  drawing?: QrDrawing;
}

/** Vista previa del recibo en pantalla: lo que se imprimirá en la impresora, con el QR dibujado. */
@Component({
  selector: 'app-receipt-preview-dialog',
  standalone: false,
  styleUrl: './receipt-preview-dialog.component.scss',
  template: `
    <app-dialog-layout title="Recibo">
      <div class="receipt" role="document" aria-label="Vista previa del recibo">
        @for (line of previewLines; track $index) {
          @if (line.drawing; as qr) {
            <svg class="qr" role="img" aria-label="QR de la factura" shape-rendering="crispEdges"
                 [attr.viewBox]="'-4 -4 ' + (qr.size + 8) + ' ' + (qr.size + 8)">
              <rect x="-4" y="-4" [attr.width]="qr.size + 8" [attr.height]="qr.size + 8" fill="#fff"></rect>
              <path [attr.d]="qr.path" fill="#000"></path>
            </svg>
          } @else {
            <p class="line" [class.center]="line.align === 'center'" [class.big]="line.big">{{ line.text }}</p>
          }
        }
      </div>
      <ion-button class="main-button" (click)="close()">Cerrar</ion-button>
    </app-dialog-layout>
  `
})
export class ReceiptPreviewDialogComponent {
  private modalController = inject(ModalController);

  /** Los renglones con el QR ya dibujado (se arma una sola vez al recibir las líneas, no en cada pintada). */
  protected previewLines: PreviewLine[] = [];

  @Input() set lines(lines: ReceiptLine[]) {
    this.previewLines = (lines ?? []).map(line => {
      const drawing = line.qr ? qrDrawing(line.qr) : undefined;
      return drawing ? { ...line, drawing } : line;
    });
  }

  close(): void {
    void this.modalController.dismiss();
  }
}

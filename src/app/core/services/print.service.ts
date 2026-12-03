import { Injectable, inject } from '@angular/core';
import { ModalController } from '@ionic/angular';
import { Receipt } from '../models/receipt';
import { ReceiptPreviewDialogComponent } from '../../shared/dialogs/receipt-preview-dialog.component';
import { receiptLines } from '../utils/receipt-text';
import { DevicePrinterService } from './device-printer.service';
import { ToastService } from './toast.service';

/**
 * Imprime un recibo en la impresora del equipo (la de Credibanco o una Bluetooth, ver `DevicePrinterService`). Si el
 * equipo no tiene impresora, o la impresora falla, lo muestra en pantalla (vista previa) para que no se pierda. Nunca lanza.
 */
@Injectable({ providedIn: 'root' })
export class PrintService {
  private modals = inject(ModalController);
  private toast = inject(ToastService);
  private printer = inject(DevicePrinterService);

  async print(receipt: Receipt): Promise<void> {
    const result = await this.printer.printReceipt(receipt);
    if (result.status === 'printed') {
      if (result.warning) {
        void this.toast.presentToastWarning(result.warning);
      }
      return;
    }
    if (result.status === 'failed') {
      void this.toast.presentToastError(`No se pudo imprimir el recibo. ${result.message}`);
    }
    await this.preview(receipt);
  }

  private async preview(receipt: Receipt): Promise<void> {
    try {
      const modal = await this.modals.create({
        component: ReceiptPreviewDialogComponent,
        componentProps: { lines: receiptLines(receipt) },
        cssClass: 'fullscreen'
      });
      await modal.present();
    } catch (error) {
      console.warn('[Print] no se pudo mostrar el recibo', error);
      void this.toast.presentToastError('No se pudo mostrar el recibo.');
    }
  }
}

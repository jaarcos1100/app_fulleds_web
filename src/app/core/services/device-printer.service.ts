import { Injectable, computed, inject } from '@angular/core';
import { Receipt } from '../models/receipt';
import { receiptLines } from '../utils/receipt-text';
import { shiftClosureLines } from '../utils/shift-closure-text';
import { BluetoothPrinterService } from './bluetooth-printer.service';
import { DataphoneService } from './dataphone.service';

/**
 * Qué pasó al imprimir: impreso (con un aviso si salió con alguna limitación), falló (con el motivo) o el equipo no tiene
 * impresora.
 */
export type DevicePrintResult =
  | { status: 'printed'; warning?: string }
  | { status: 'failed'; message: string }
  | { status: 'no-printer' };

/**
 * La impresora del equipo, sin pantallas ni avisos (eso lo hace `PrintService`). Elige en este orden:
 *  1. la impresora de Credibanco (Android con la opción activada), por su plugin;
 *  2. si no, la impresora Bluetooth elegida en la configuración del equipo (ESC/POS).
 * Nunca lanza.
 */
@Injectable({ providedIn: 'root' })
export class DevicePrinterService {
  private dataphone = inject(DataphoneService);
  private bluetooth = inject(BluetoothPrinterService);

  /** El equipo tiene una impresora (la de Credibanco o una Bluetooth). */
  readonly hasPrinter = computed(() => this.dataphone.canPrint() || this.bluetooth.canPrint());

  async printReceipt(receipt: Receipt): Promise<DevicePrintResult> {
    if (this.dataphone.canPrint()) {
      const printed = await this.dataphone.print(receipt);
      if (!printed.ok) {
        return { status: 'failed', message: 'Verifica la impresora del equipo.' };
      }
      return printed.warning ? { status: 'printed', warning: printed.warning } : { status: 'printed' };
    }
    if (this.bluetooth.canPrint()) {
      const result = await this.bluetooth.print(receiptLines(receipt));
      return result.ok ? { status: 'printed' } : { status: 'failed', message: result.message };
    }
    return { status: 'no-printer' };
  }

  /** Imprime el ticket de cierre de turno que entregó el servidor. */
  async printShiftClosure(ticket: unknown): Promise<DevicePrintResult> {
    if (this.dataphone.canPrint()) {
      return await this.dataphone.printShiftClosure(ticket)
        ? { status: 'printed' }
        : { status: 'failed', message: 'Verifica la impresora del equipo.' };
    }
    if (this.bluetooth.canPrint()) {
      const lines = shiftClosureLines(ticket);
      if (lines.length === 0) {
        return { status: 'failed', message: 'El ticket de cierre no trae datos para imprimir.' };
      }
      const result = await this.bluetooth.print(lines);
      return result.ok ? { status: 'printed' } : { status: 'failed', message: result.message };
    }
    return { status: 'no-printer' };
  }
}

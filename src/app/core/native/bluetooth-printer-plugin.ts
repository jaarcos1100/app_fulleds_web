import { InjectionToken } from '@angular/core';
import { registerPlugin } from '@capacitor/core';

/** Impresora emparejada en los ajustes de Bluetooth de Android. */
export interface PairedPrinter {
  name: string;
  /** Dirección MAC: identifica la impresora. */
  address: string;
}

/**
 * Plugin nativo de impresión por Bluetooth clásico (`plugins/bluetooth-printer`, solo Android). No sabe de recibos: recibe
 * los bytes ESC/POS ya armados por la app (`core/utils/escpos.ts`). Sus rechazos traen `code` (ver el plugin en Java).
 */
export interface BluetoothPrinterPlugin {
  /** Impresoras (y demás dispositivos) emparejados con el equipo. Pide el permiso de Bluetooth la primera vez. */
  listPaired(): Promise<{ devices: PairedPrinter[] }>;
  /**
   * Manda el recibo a la impresora, por partes y en orden: bytes ESC/POS (en base64) o un QR que el plugin dibuja como
   * imagen de `width` puntos. Resuelve cuando terminó de mandarlo.
   */
  print(options: { address: string; parts: BluetoothPrintPart[] }): Promise<void>;
}

export type BluetoothPrintPart = { data: string } | { qr: string; width: number };

export const BluetoothPrinter = registerPlugin<BluetoothPrinterPlugin>('BluetoothPrinter');

/** Envuelto en un objeto simple, como el del datáfono: el proxy de Capacitor responde a `then` y se confunde con una promesa. */
export const BLUETOOTH_PRINTER = new InjectionToken<BluetoothPrinterPlugin>('bluetoothPrinter', {
  providedIn: 'root',
  factory: () => ({
    listPaired: () => BluetoothPrinter.listPaired(),
    print: (options) => BluetoothPrinter.print(options)
  })
});

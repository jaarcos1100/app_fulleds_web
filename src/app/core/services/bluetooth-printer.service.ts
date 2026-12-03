import { Injectable, computed, inject } from '@angular/core';
import { ReceiptLine } from '../models/receipt';
import { BLUETOOTH_PRINTER, BluetoothPrintPart, PairedPrinter } from '../native/bluetooth-printer-plugin';
import { IS_ANDROID } from '../native/dataphone-plugin';
import { encodeLines, EscposPart, toBase64 } from '../utils/escpos';
import { BluetoothPrinterSetting, DeviceSettingsService } from './device-settings.service';

/** Qué dice el plugin cuando algo falla (`code` del rechazo) → texto para el islero. */
const MESSAGES: Record<string, string> = {
  BLUETOOTH_UNAVAILABLE: 'Este equipo no tiene Bluetooth.',
  BLUETOOTH_OFF: 'El Bluetooth está apagado. Enciéndelo e intenta de nuevo.',
  PERMISSION_DENIED: 'Falta el permiso de dispositivos cercanos (Bluetooth). Concédelo en los ajustes de la app.',
  DEVICE_NOT_FOUND: 'La impresora ya no está emparejada con este equipo. Emparéjala en los ajustes de Bluetooth.',
  CONNECT_FAILED: 'No se pudo conectar con la impresora. Verifica que esté encendida y cerca.',
  WRITE_FAILED: 'Se cortó la conexión con la impresora mientras imprimía.'
};

/** El motivo de un error del plugin, en palabras del islero. */
export function bluetoothErrorMessage(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && MESSAGES[code]) {
    return MESSAGES[code];
  }
  return 'No se pudo usar la impresora Bluetooth.';
}

/** Las partes del recibo como las recibe el plugin: los bytes en base64; el QR tal cual (lo dibuja el plugin). */
export function toPluginParts(parts: EscposPart[]): BluetoothPrintPart[] {
  return parts.map(part => ('qr' in part ? { qr: part.qr, width: part.width } : { data: toBase64(part.data) }));
}

/** Resultado de imprimir: `ok` o el motivo para mostrarle al islero. */
export type BluetoothPrintResult = { ok: true } | { ok: false; message: string };

/**
 * Impresora térmica Bluetooth (ESC/POS) para los equipos que no son la impresora de Credibanco: celulares o tablets con
 * una impresora emparejada. Arma los bytes con las mismas líneas de la vista previa y los manda por el plugin. Solo en
 * Android. Nunca lanza: devuelve el resultado.
 */
@Injectable({ providedIn: 'root' })
export class BluetoothPrinterService {
  private plugin = inject(BLUETOOTH_PRINTER);
  private android = inject(IS_ANDROID);
  private settings = inject(DeviceSettingsService);

  /**
   * Se imprime por Bluetooth: Android, con una impresora elegida y sin la impresora de Credibanco (si el equipo la tiene,
   * se usa esa).
   */
  readonly canPrint = computed(() => this.android && !this.settings.printer() && this.settings.bluetoothPrinter() !== null);

  /** Impresoras emparejadas con el equipo, para elegir una. Lanza un Error con el motivo si no se pueden listar. */
  async pairedPrinters(): Promise<PairedPrinter[]> {
    if (!this.android) {
      throw new Error('La impresora Bluetooth solo funciona en la app de Android.');
    }
    try {
      const { devices } = await this.plugin.listPaired();
      return (devices ?? [])
        .filter(device => typeof device?.address === 'string' && device.address)
        .map(device => ({ name: device.name || device.address, address: device.address }));
    } catch (error) {
      throw new Error(bluetoothErrorMessage(error));
    }
  }

  /** Imprime las líneas en la impresora configurada del equipo. */
  print(lines: ReceiptLine[]): Promise<BluetoothPrintResult> {
    const printer = this.settings.bluetoothPrinter();
    if (!this.canPrint() || !printer) {
      return Promise.resolve({ ok: false, message: 'No hay una impresora Bluetooth configurada.' });
    }
    return this.printOn(printer, lines);
  }

  /** Imprime en una impresora dada (la prueba de la configuración, antes de guardarla). */
  async printOn(printer: BluetoothPrinterSetting, lines: ReceiptLine[]): Promise<BluetoothPrintResult> {
    if (!this.android) {
      return { ok: false, message: 'La impresora Bluetooth solo funciona en la app de Android.' };
    }
    try {
      await this.plugin.print({ address: printer.address, parts: toPluginParts(encodeLines(lines, printer.paper)) });
      return { ok: true };
    } catch (error) {
      console.warn('[BluetoothPrinter] no se pudo imprimir', error);
      return { ok: false, message: bluetoothErrorMessage(error) };
    }
  }
}

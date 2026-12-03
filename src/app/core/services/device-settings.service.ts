import { Injectable, inject, signal } from '@angular/core';
import { PaperWidth } from '../utils/escpos';
import { StorageService } from './storage.service';

/** Impresora térmica Bluetooth elegida para el equipo (emparejada en los ajustes de Android). */
export interface BluetoothPrinterSetting {
  name: string;
  /** Dirección MAC de la impresora. */
  address: string;
  paper: PaperWidth;
}

export interface DeviceSettings {
  /** El equipo es un datáfono de Credibanco (cobro con tarjeta). */
  dataphone: boolean;
  /** El equipo tiene la impresora integrada de Credibanco. */
  printer: boolean;
  /** Impresora Bluetooth para cuando el equipo no tiene la de Credibanco. */
  bluetoothPrinter?: BluetoothPrinterSetting | null;
}

const KEY = 'deviceSettings';

/** Lo guardado solo vale si está completo: una impresora a medias se descarta. */
function parseBluetoothPrinter(value: unknown): BluetoothPrinterSetting | null {
  const saved = value as Partial<BluetoothPrinterSetting> | null | undefined;
  if (!saved || typeof saved.address !== 'string' || !saved.address || (saved.paper !== 58 && saved.paper !== 80)) {
    return null;
  }
  return { name: typeof saved.name === 'string' ? saved.name : '', address: saved.address, paper: saved.paper };
}

/**
 * Configuración del equipo donde corre la app. Se cambia desde el login y se guarda en el dispositivo.
 * Equivale a `isDatafono` e `isPrint` (`is_integrate_print`) de la app original de isleros; la impresora Bluetooth es nueva.
 */
@Injectable({ providedIn: 'root' })
export class DeviceSettingsService {
  private storage = inject(StorageService);

  private readonly saved = this.storage.get<Partial<DeviceSettings>>(KEY, {});

  readonly dataphone = signal(this.saved.dataphone === true);
  readonly printer = signal(this.saved.printer === true);
  readonly bluetoothPrinter = signal<BluetoothPrinterSetting | null>(parseBluetoothPrinter(this.saved.bluetoothPrinter));

  save(settings: DeviceSettings): void {
    const bluetoothPrinter = parseBluetoothPrinter(settings.bluetoothPrinter);
    this.dataphone.set(settings.dataphone);
    this.printer.set(settings.printer);
    this.bluetoothPrinter.set(bluetoothPrinter);
    this.storage.set(KEY, { dataphone: settings.dataphone, printer: settings.printer, bluetoothPrinter });
  }

  /**
   * Contraseña para guardar cambios: "app" + los minutos actuales con dos dígitos (igual que la app original).
   * TODO(seguridad): está en el cliente y se puede deducir; debería validarse con el backend.
   */
  isPasswordValid(password: string, now: Date = new Date()): boolean {
    return password === 'app' + now.getMinutes().toString().padStart(2, '0');
  }
}

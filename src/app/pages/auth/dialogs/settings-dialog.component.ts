import { Component, inject, signal } from '@angular/core';
import { FormControl } from '@angular/forms';
import { ModalController } from '@ionic/angular';
import { PairedPrinter } from '../../../core/native/bluetooth-printer-plugin';
import { BluetoothPrinterService } from '../../../core/services/bluetooth-printer.service';
import { BluetoothPrinterSetting, DeviceSettingsService } from '../../../core/services/device-settings.service';
import { ToastService } from '../../../core/services/toast.service';
import { ReceiptLine } from '../../../core/models/receipt';
import { COLUMNS, PaperWidth } from '../../../core/utils/escpos';

/** Hoja de prueba: muestra el ancho que cabe en el papel. La impresora Bluetooth imprime sin tildes. */
export function testPageLines(printer: BluetoothPrinterSetting, now = new Date()): ReceiptLine[] {
  const columns = COLUMNS[printer.paper];
  const ruler = '1234567890'.repeat(Math.ceil(columns / 10)).slice(0, columns);
  return [
    { text: 'PRUEBA DE IMPRESION', align: 'center', big: true },
    { text: '', align: 'center' },
    { text: `Impresora: ${printer.name}`, align: 'left' },
    { text: `Papel: ${printer.paper} mm (${columns} caracteres)`, align: 'left' },
    { text: ruler, align: 'left' },
    { text: `Fecha: ${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`, align: 'left' },
    { text: '', align: 'center' },
    { text: 'Si lees esto la impresora quedo lista', align: 'center' }
  ];
}

/** Configuración del equipo: datáfono e impresora de Credibanco, e impresora Bluetooth. Guardar exige la contraseña. */
@Component({
  selector: 'app-settings-dialog',
  standalone: false,
  templateUrl: './settings-dialog.component.html',
  styleUrl: './settings-dialog.component.scss'
})
export class SettingsDialogComponent {
  private settings = inject(DeviceSettingsService);
  private bluetooth = inject(BluetoothPrinterService);
  private toast = inject(ToastService);
  private modalController = inject(ModalController);

  readonly dataphone = signal(this.settings.dataphone());
  readonly printer = signal(this.settings.printer());

  /** Impresora Bluetooth elegida (se guarda con el botón Guardar). */
  readonly bluetoothPrinter = signal<BluetoothPrinterSetting | null>(this.settings.bluetoothPrinter());
  /** Impresoras emparejadas encontradas al buscar (`undefined` = aún no se ha buscado). */
  readonly paired = signal<PairedPrinter[] | undefined>(undefined);
  readonly searching = signal(false);
  readonly testing = signal(false);
  readonly bluetoothError = signal('');
  readonly papers: PaperWidth[] = [58, 80];

  readonly password = new FormControl('', { nonNullable: true });
  readonly passwordError = signal('');

  async searchPrinters(): Promise<void> {
    if (this.searching()) {
      return;
    }
    this.searching.set(true);
    this.bluetoothError.set('');
    try {
      this.paired.set(await this.bluetooth.pairedPrinters());
    } catch (error) {
      this.paired.set(undefined);
      this.bluetoothError.set(error instanceof Error ? error.message : 'No se pudieron buscar las impresoras.');
    } finally {
      this.searching.set(false);
    }
  }

  choosePrinter(device: PairedPrinter): void {
    this.bluetoothPrinter.set({ name: device.name, address: device.address, paper: this.bluetoothPrinter()?.paper ?? 58 });
    this.paired.set(undefined);
    this.bluetoothError.set('');
  }

  setPaper(paper: PaperWidth): void {
    const current = this.bluetoothPrinter();
    if (current) {
      this.bluetoothPrinter.set({ ...current, paper });
    }
  }

  removePrinter(): void {
    this.bluetoothPrinter.set(null);
    this.bluetoothError.set('');
  }

  async printTest(): Promise<void> {
    const printer = this.bluetoothPrinter();
    if (!printer || this.testing()) {
      return;
    }
    this.testing.set(true);
    this.bluetoothError.set('');
    try {
      const result = await this.bluetooth.printOn(printer, testPageLines(printer));
      if (result.ok) {
        void this.toast.presentToastOk('Prueba enviada a la impresora');
      } else {
        this.bluetoothError.set(result.message);
      }
    } finally {
      this.testing.set(false);
    }
  }

  save(): void {
    if (!this.settings.isPasswordValid(this.password.value)) {
      this.passwordError.set(this.password.value ? 'Contraseña incorrecta' : 'Ingresa la contraseña');
      void this.toast.presentToastError('Contraseña incorrecta');
      return;
    }
    this.settings.save({ dataphone: this.dataphone(), printer: this.printer(), bluetoothPrinter: this.bluetoothPrinter() });
    void this.toast.presentToastOk('Datos guardados');
    void this.modalController.dismiss(null, 'saved');
  }
}

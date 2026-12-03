import { TestBed } from '@angular/core/testing';
import { BluetoothPrinterService } from '../../../core/services/bluetooth-printer.service';
import { DeviceSettingsService } from '../../../core/services/device-settings.service';
import { setup, textOf } from '../../../../testing/component-test';
import { SettingsDialogComponent, testPageLines } from './settings-dialog.component';

describe('SettingsDialogComponent', () => {
  // Contraseña válida en este momento: "app" + minutos (se calcula justo antes de usarla).
  const validPassword = () => 'app' + new Date().getMinutes().toString().padStart(2, '0');

  const bluetooth = { pairedPrinters: vi.fn(), printOn: vi.fn() };
  const printer = { name: 'MTP-II', address: '00:11:22:33:44:55', paper: 58 as const };

  const create = () => {
    const ctx = setup(SettingsDialogComponent, [{ provide: BluetoothPrinterService, useValue: bluetooth }]);
    ctx.fixture.detectChanges();
    return { ...ctx, dialog: ctx.fixture.componentInstance, settings: TestBed.inject(DeviceSettingsService) };
  };

  beforeEach(() => {
    localStorage.clear();
    bluetooth.pairedPrinters.mockReset().mockResolvedValue([]);
    bluetooth.printOn.mockReset().mockResolvedValue({ ok: true });
  });

  it('muestra las dos opciones de Credibanco', () => {
    const { fixture } = create();
    const labels = Array.from(fixture.nativeElement.querySelectorAll('.setting')).map(s => textOf(s as Element));
    expect(labels).toEqual(['¿Es datáfono de Credibanco?', '¿Es impresora de Credibanco?']);
  });

  it('arranca con lo que ya estaba guardado', () => {
    localStorage.setItem('eds.deviceSettings', JSON.stringify({ dataphone: true, printer: false }));
    TestBed.resetTestingModule();
    const { dialog } = create();

    expect(dialog.dataphone()).toBe(true);
    expect(dialog.printer()).toBe(false);
  });

  it('con la contraseña correcta guarda la configuración y cierra', () => {
    const { dialog, settings, stubs } = create();
    dialog.dataphone.set(true);
    dialog.printer.set(true);
    dialog.password.setValue(validPassword());

    dialog.save();

    expect(settings.dataphone()).toBe(true);
    expect(settings.printer()).toBe(true);
    expect(stubs.toast.presentToastOk).toHaveBeenCalledWith('Datos guardados');
    expect(stubs.modal.dismiss).toHaveBeenCalledWith(null, 'saved');
  });

  it('con contraseña incorrecta no guarda nada', () => {
    const { dialog, settings, stubs } = create();
    dialog.dataphone.set(true);
    dialog.password.setValue('clave-mala');

    dialog.save();

    expect(dialog.passwordError()).toBe('Contraseña incorrecta');
    expect(settings.dataphone()).toBe(false);
    expect(stubs.toast.presentToastError).toHaveBeenCalledWith('Contraseña incorrecta');
    expect(stubs.modal.dismiss).not.toHaveBeenCalled();
  });

  it('sin contraseña pide que la ingrese', () => {
    const { dialog, stubs } = create();

    dialog.save();

    expect(dialog.passwordError()).toBe('Ingresa la contraseña');
    expect(stubs.modal.dismiss).not.toHaveBeenCalled();
  });

  it('cambiar las opciones sin guardar no modifica la configuración', () => {
    const { dialog, settings } = create();

    dialog.dataphone.set(true);

    expect(settings.dataphone()).toBe(false);
  });

  describe('impresora Bluetooth', () => {
    it('busca las emparejadas, elige una (58 mm por defecto) y la guarda con la contraseña', async () => {
      bluetooth.pairedPrinters.mockResolvedValue([{ name: 'MTP-II', address: '00:11:22:33:44:55' }, { name: 'Audífonos', address: 'AA' }]);
      const { fixture, dialog, settings } = create();

      await dialog.searchPrinters();
      fixture.detectChanges();
      const devices = Array.from(fixture.nativeElement.querySelectorAll('.device')) as HTMLElement[];
      expect(devices.map(device => textOf(device.querySelector('.chosen-name')))).toEqual(['MTP-II', 'Audífonos']);

      devices[0].click();
      fixture.detectChanges();
      expect(dialog.bluetoothPrinter()).toEqual(printer);
      expect(fixture.nativeElement.querySelector('.device')).toBeNull();

      dialog.setPaper(80);
      dialog.password.setValue(validPassword());
      dialog.save();

      expect(settings.bluetoothPrinter()).toEqual({ ...printer, paper: 80 });
    });

    it('sin emparejadas explica que hay que emparejarla en Android', async () => {
      const { fixture, dialog } = create();

      await dialog.searchPrinters();
      fixture.detectChanges();

      expect(textOf(fixture.nativeElement)).toContain('Empareja la impresora en los ajustes de Bluetooth de Android');
    });

    it('si no se puede buscar muestra el motivo', async () => {
      bluetooth.pairedPrinters.mockRejectedValue(new Error('El Bluetooth está apagado.'));
      const { fixture, dialog } = create();

      await dialog.searchPrinters();
      fixture.detectChanges();

      expect(textOf(fixture.nativeElement.querySelector('[role="alert"]'))).toBe('El Bluetooth está apagado.');
    });

    it('imprime una prueba en la impresora elegida, aunque aún no se haya guardado', async () => {
      const { dialog, stubs } = create();
      dialog.choosePrinter(printer);

      await dialog.printTest();

      expect(bluetooth.printOn).toHaveBeenCalledWith(printer, expect.any(Array));
      expect(stubs.toast.presentToastOk).toHaveBeenCalledWith('Prueba enviada a la impresora');
    });

    it('si la prueba falla muestra el motivo', async () => {
      bluetooth.printOn.mockResolvedValue({ ok: false, message: 'No se pudo conectar con la impresora.' });
      const { dialog } = create();
      dialog.choosePrinter(printer);

      await dialog.printTest();

      expect(dialog.bluetoothError()).toBe('No se pudo conectar con la impresora.');
    });

    it('quitar la impresora la borra al guardar', () => {
      localStorage.setItem('eds.deviceSettings', JSON.stringify({ dataphone: false, printer: false, bluetoothPrinter: printer }));
      TestBed.resetTestingModule();
      const { dialog, settings } = create();
      expect(dialog.bluetoothPrinter()).toEqual(printer);

      dialog.removePrinter();
      dialog.password.setValue(validPassword());
      dialog.save();

      expect(settings.bluetoothPrinter()).toBeNull();
    });

    it('la hoja de prueba muestra el ancho que cabe en el papel', () => {
      const texts = testPageLines(printer, new Date(2026, 10, 20)).map(line => line.text);

      expect(texts).toContain('12345678901234567890123456789012');
      expect(texts).toContain('Papel: 58 mm (32 caracteres)');
      expect(testPageLines({ ...printer, paper: 80 }).map(line => line.text)).toContain('1234567890'.repeat(5).slice(0, 48));
    });
  });
});

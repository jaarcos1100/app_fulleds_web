import { TestBed } from '@angular/core/testing';
import { DeviceSettingsService } from './device-settings.service';

describe('DeviceSettingsService', () => {
  const create = () => {
    TestBed.resetTestingModule();
    return TestBed.inject(DeviceSettingsService);
  };

  beforeEach(() => localStorage.clear());

  it('por defecto no es datáfono ni tiene impresora de Credibanco', () => {
    const settings = create();
    expect(settings.dataphone()).toBe(false);
    expect(settings.printer()).toBe(false);
  });

  it('guarda la configuración y la recuerda al reabrir la app', () => {
    create().save({ dataphone: true, printer: false });

    const reopened = create();

    expect(reopened.dataphone()).toBe(true);
    expect(reopened.printer()).toBe(false);
  });

  it('cada opción es independiente', () => {
    const settings = create();

    settings.save({ dataphone: false, printer: true });

    expect(settings.dataphone()).toBe(false);
    expect(settings.printer()).toBe(true);
  });

  it('ignora datos guardados dañados', () => {
    localStorage.setItem('eds.deviceSettings', '{"dataphone":"si","printer":1}');
    const settings = create();
    expect(settings.dataphone()).toBe(false);
    expect(settings.printer()).toBe(false);
  });

  describe('impresora Bluetooth', () => {
    const printer = { name: 'MTP-II', address: '00:11:22:33:44:55', paper: 80 as const };

    it('por defecto no hay; se guarda y se recuerda al reabrir la app', () => {
      expect(create().bluetoothPrinter()).toBeNull();

      create().save({ dataphone: false, printer: false, bluetoothPrinter: printer });

      expect(create().bluetoothPrinter()).toEqual(printer);
    });

    it('guardar sin impresora la quita', () => {
      const settings = create();
      settings.save({ dataphone: false, printer: false, bluetoothPrinter: printer });

      settings.save({ dataphone: true, printer: false });

      expect(settings.bluetoothPrinter()).toBeNull();
      expect(create().bluetoothPrinter()).toBeNull();
    });

    it('descarta una impresora guardada incompleta o con un papel que no existe', () => {
      localStorage.setItem('eds.deviceSettings', JSON.stringify({ bluetoothPrinter: { name: 'X', address: 'AA', paper: 70 } }));
      expect(create().bluetoothPrinter()).toBeNull();

      localStorage.setItem('eds.deviceSettings', JSON.stringify({ bluetoothPrinter: { name: 'X', paper: 58 } }));
      expect(create().bluetoothPrinter()).toBeNull();
    });
  });

  describe('contraseña', () => {
    it('es "app" más los minutos actuales con dos dígitos', () => {
      const settings = create();
      expect(settings.isPasswordValid('app07', new Date(2026, 9, 22, 10, 7))).toBe(true);
      expect(settings.isPasswordValid('app45', new Date(2026, 9, 22, 10, 45))).toBe(true);
    });

    it('rechaza una contraseña de otro minuto o mal escrita', () => {
      const settings = create();
      const now = new Date(2026, 9, 22, 10, 7);
      expect(settings.isPasswordValid('app08', now)).toBe(false);
      expect(settings.isPasswordValid('app7', now)).toBe(false);
      expect(settings.isPasswordValid('', now)).toBe(false);
    });
  });
});

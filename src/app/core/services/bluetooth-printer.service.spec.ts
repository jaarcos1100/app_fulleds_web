import { TestBed } from '@angular/core/testing';
import { BLUETOOTH_PRINTER } from '../native/bluetooth-printer-plugin';
import { IS_ANDROID } from '../native/dataphone-plugin';
import { encodeLines } from '../utils/escpos';
import { bluetoothErrorMessage, BluetoothPrinterService, toPluginParts } from './bluetooth-printer.service';
import { DeviceSettingsService } from './device-settings.service';

describe('BluetoothPrinterService', () => {
  const plugin = { listPaired: vi.fn(), print: vi.fn() };
  const printer = { name: 'MTP-II', address: '00:11:22:33:44:55', paper: 58 as const };
  const lines = [{ text: 'Hola', align: 'left' as const }];

  const create = (android = true) => {
    TestBed.configureTestingModule({
      providers: [{ provide: BLUETOOTH_PRINTER, useValue: plugin }, { provide: IS_ANDROID, useValue: android }]
    });
    return { service: TestBed.inject(BluetoothPrinterService), settings: TestBed.inject(DeviceSettingsService) };
  };

  beforeEach(() => {
    localStorage.clear();
    plugin.listPaired.mockReset().mockResolvedValue({ devices: [] });
    plugin.print.mockReset().mockResolvedValue(undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  describe('canPrint', () => {
    it('solo en Android, con una impresora elegida y sin la impresora de Credibanco', () => {
      const { service, settings } = create();
      expect(service.canPrint()).toBe(false);

      settings.save({ dataphone: false, printer: false, bluetoothPrinter: printer });
      expect(service.canPrint()).toBe(true);

      settings.save({ dataphone: false, printer: true, bluetoothPrinter: printer });
      expect(service.canPrint()).toBe(false);
    });

    it('fuera de Android nunca', () => {
      const { service, settings } = create(false);
      settings.save({ dataphone: false, printer: false, bluetoothPrinter: printer });

      expect(service.canPrint()).toBe(false);
    });
  });

  it('lista las impresoras emparejadas; sin nombre muestra la dirección', async () => {
    plugin.listPaired.mockResolvedValue({ devices: [{ name: 'MTP-II', address: 'AA' }, { name: '', address: 'BB' }, { name: 'x', address: '' }] });
    const { service } = create();

    expect(await service.pairedPrinters()).toEqual([{ name: 'MTP-II', address: 'AA' }, { name: 'BB', address: 'BB' }]);
  });

  it('si no se pueden listar lanza el motivo en palabras del islero', async () => {
    plugin.listPaired.mockRejectedValue({ code: 'BLUETOOTH_OFF', message: 'off' });
    const { service } = create();

    await expect(service.pairedPrinters()).rejects.toThrow('El Bluetooth está apagado. Enciéndelo e intenta de nuevo.');
  });

  it('fuera de Android no busca', async () => {
    const { service } = create(false);

    await expect(service.pairedPrinters()).rejects.toThrow('solo funciona en la app de Android');
    expect(plugin.listPaired).not.toHaveBeenCalled();
  });

  it('imprime en la impresora configurada las partes ESC/POS de las líneas, al ancho de su papel', async () => {
    const { service, settings } = create();
    settings.save({ dataphone: false, printer: false, bluetoothPrinter: { ...printer, paper: 80 } });

    expect(await service.print(lines)).toEqual({ ok: true });

    expect(plugin.print).toHaveBeenCalledWith({ address: printer.address, parts: toPluginParts(encodeLines(lines, 80)) });
  });

  it('al plugin le llegan los bytes en base64 y el QR tal cual', () => {
    expect(toPluginParts([{ data: Uint8Array.from([0x1b, 0x40, 0xa4]) }, { qr: 'https://x', width: 240 }]))
      .toEqual([{ data: 'G0Ck' }, { qr: 'https://x', width: 240 }]);
  });

  it('sin impresora configurada no imprime', async () => {
    const { service } = create();

    expect(await service.print(lines)).toEqual({ ok: false, message: 'No hay una impresora Bluetooth configurada.' });
    expect(plugin.print).not.toHaveBeenCalled();
  });

  it('si la impresora falla devuelve el motivo y no lanza', async () => {
    plugin.print.mockRejectedValue({ code: 'CONNECT_FAILED' });
    const { service } = create();

    expect(await service.printOn(printer, lines)).toEqual({
      ok: false, message: 'No se pudo conectar con la impresora. Verifica que esté encendida y cerca.'
    });
  });

  it('un error sin código conocido tiene un motivo general', () => {
    expect(bluetoothErrorMessage(new Error('x'))).toBe('No se pudo usar la impresora Bluetooth.');
    expect(bluetoothErrorMessage({ code: 'PERMISSION_DENIED' })).toContain('permiso de dispositivos cercanos');
  });
});

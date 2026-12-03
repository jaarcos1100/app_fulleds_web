import { TestBed } from '@angular/core/testing';
import { DATAPHONE, IS_ANDROID } from '../native/dataphone-plugin';
import { Receipt } from '../models/receipt';
import { DataphoneService, QR_PERMISSION_WARNING, QR_SELL_APPROVED_CODE, SELL_APPROVED_CODE } from './dataphone.service';
import { DeviceSettingsService } from './device-settings.service';

const receipt: Receipt = {
  entity: 'recibo', method: 'CREATE', tipo: 1, copia: 0, is_vale: 0, provisional: true,
  data: {
    o: { ti: 'ESTACION DE SERVICIO', na: 'Norte' },
    general: { numero: '', fecha: '2026-11-5', hora: '09:07' },
    cli: { n: 'CONSUMIDOR FINAL', d: '222222222222-7' }
  },
  isla: 1, posicion: 121, prod: [{ n: 'DIESEL', p: 10000, c: 2, v: 20000 }], sub_total: 20000, imp: 0, ret: 0, total: 20000, islero: 'ANA'
};

describe('DataphoneService', () => {
  const plugin = {
    echo: vi.fn(), startSell: vi.fn(), startSellQR: vi.fn(), startSellBreB: vi.fn(), print: vi.fn(), printShiftClosureTicket: vi.fn()
  };

  /** Arma el servicio como en un equipo Android o como en el navegador, con las opciones del equipo dadas. */
  const create = (android: boolean, settings: { dataphone: boolean; printer: boolean }) => {
    localStorage.clear();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: DATAPHONE, useValue: plugin },
        { provide: IS_ANDROID, useValue: android }
      ]
    });
    TestBed.inject(DeviceSettingsService).save(settings);
    return TestBed.inject(DataphoneService);
  };

  beforeEach(() => {
    plugin.startSell.mockReset().mockResolvedValue({ resultCode: SELL_APPROVED_CODE });
    plugin.startSellBreB.mockReset().mockResolvedValue({ resultCode: QR_SELL_APPROVED_CODE });
    plugin.print.mockReset().mockResolvedValue(undefined);
    plugin.printShiftClosureTicket.mockReset().mockResolvedValue(undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  describe('disponibilidad', () => {
    it('solo hay datáfono e impresora en Android y con la opción activada', () => {
      const both = create(true, { dataphone: true, printer: true });
      expect(both.canCharge()).toBe(true);
      expect(both.canPrint()).toBe(true);

      const onlyPrinter = create(true, { dataphone: false, printer: true });
      expect(onlyPrinter.canCharge()).toBe(false);
      expect(onlyPrinter.canPrint()).toBe(true);

      const browser = create(false, { dataphone: true, printer: true });
      expect(browser.canCharge()).toBe(false);
      expect(browser.canPrint()).toBe(false);
    });
  });

  describe('charge', () => {
    it('cobra con tarjeta: manda los valores como texto en pesos enteros y aprueba con el código 6000', async () => {
      const service = create(true, { dataphone: true, printer: false });

      const result = await service.charge(20000.4, 3200.6);

      expect(plugin.startSell).toHaveBeenCalledWith({ amount: '20000', tax: '3201', tip: '0', iac: '0' });
      expect(result).toEqual({ approved: true, code: 6000 });
    });

    it('si el datáfono responde con otro código no se aprobó', async () => {
      plugin.startSell.mockResolvedValue({ resultCode: 0 });

      const result = await create(true, { dataphone: true, printer: false }).charge(5000);

      expect(result).toMatchObject({ approved: false, code: 0, message: 'El cobro con tarjeta no se aprobó.' });
    });

    it('si el datáfono no responde con un código, tampoco se aprueba', async () => {
      plugin.startSell.mockResolvedValue({});

      const result = await create(true, { dataphone: true, printer: false }).charge(5000);

      expect(result.approved).toBe(false);
      expect(result.code).toBeUndefined();
    });

    it('si el plugin falla devuelve el motivo y no lanza', async () => {
      plugin.startSell.mockRejectedValue(new Error('SDK instance is null'));

      const result = await create(true, { dataphone: true, printer: false }).charge(5000);

      expect(result).toEqual({ approved: false, message: 'SDK instance is null' });
    });

    it('un fallo sin mensaje usa uno general', async () => {
      plugin.startSell.mockRejectedValue('error');

      const result = await create(true, { dataphone: true, printer: false }).charge(5000);

      expect(result.message).toBe('No se pudo cobrar con el datáfono.');
    });

    it('sin datáfono configurado no cobra ni llama al plugin', async () => {
      const result = await create(true, { dataphone: false, printer: true }).charge(5000);

      expect(result).toEqual({ approved: false, message: 'Este equipo no tiene datáfono configurado.' });
      expect(plugin.startSell).not.toHaveBeenCalled();
    });

    it('no cobra valores menores a $1', async () => {
      const service = create(true, { dataphone: true, printer: false });

      expect((await service.charge(0)).approved).toBe(false);
      expect((await service.charge(0.4)).approved).toBe(false);
      expect((await service.charge(Number.NaN)).approved).toBe(false);
      expect(plugin.startSell).not.toHaveBeenCalled();
    });

    it('un impuesto negativo se deja en cero', async () => {
      await create(true, { dataphone: true, printer: false }).charge(5000, -10);

      expect(plugin.startSell).toHaveBeenCalledWith(expect.objectContaining({ tax: '0' }));
    });

    it('con Bre-B abre la pantalla Bre-B (no el QR tradicional) y aprueba con el código 8000', async () => {
      const result = await create(true, { dataphone: true, printer: false }).charge(15000, 0, 'qr');

      expect(plugin.startSellBreB).toHaveBeenCalledWith({ amount: '15000', tax: '0', tip: '0', iac: '0' });
      expect(plugin.startSellQR).not.toHaveBeenCalled();
      expect(plugin.startSell).not.toHaveBeenCalled();
      expect(result).toEqual({ approved: true, code: 8000 });
    });

    it('con Bre-B aprueba el 6000 que manda el datáfono si el autorizador respondió 00', async () => {
      plugin.startSellBreB.mockResolvedValue({
        resultCode: SELL_APPROVED_CODE,
        extras: { RESPONSE_CODE: '00', AUTORIZATION_SELL_APPROVED: '347319', FRANCHISE_TO_PRINT: 'BRE-B' }
      });

      const result = await create(true, { dataphone: true, printer: false }).charge(4560, 0, 'qr');

      expect(result).toEqual({ approved: true, code: SELL_APPROVED_CODE });
    });

    it('con un código del autorizador distinto de 00 no se aprueba, aunque llegue 6000 u 8000', async () => {
      const service = create(true, { dataphone: true, printer: false });

      plugin.startSell.mockResolvedValue({ resultCode: SELL_APPROVED_CODE, extras: { RESPONSE_CODE: '51' } });
      expect(await service.charge(15000))
        .toMatchObject({ approved: false, code: 6000, message: 'El cobro con tarjeta no se aprobó: 51' });

      plugin.startSellBreB.mockResolvedValue({ resultCode: QR_SELL_APPROVED_CODE, extras: { RESPONSE_CODE: '05' } });
      expect((await service.charge(15000, 0, 'qr')).approved).toBe(false);
    });

    it('con Bre-B, el 6000 sin código del autorizador o un rechazo (8010) no aprueban', async () => {
      const service = create(true, { dataphone: true, printer: false });

      plugin.startSellBreB.mockResolvedValue({ resultCode: SELL_APPROVED_CODE });
      expect((await service.charge(15000, 0, 'qr')).approved).toBe(false);

      plugin.startSellBreB.mockResolvedValue({ resultCode: 8010 });
      expect(await service.charge(15000, 0, 'qr'))
        .toMatchObject({ approved: false, code: 8010, message: 'El pago con Bre-B no se aprobó.' });
    });
  });

  describe('print', () => {
    it('manda el recibo al plugin como texto', async () => {
      const printed = await create(true, { dataphone: false, printer: true }).print(receipt);

      expect(printed).toEqual({ ok: true });
      expect(JSON.parse(plugin.print.mock.calls[0][0].json)).toMatchObject({ entity: 'recibo', provisional: true, total: 20000 });
    });

    it('si salió sin QR porque la app de impresión de Credibanco no tiene permiso, avisa cómo darlo', async () => {
      plugin.print.mockResolvedValue({ qrWithoutPermission: true });

      expect(await create(true, { dataphone: false, printer: true }).print(receipt)).toEqual({ ok: true, warning: QR_PERMISSION_WARNING });
      expect(QR_PERMISSION_WARNING).toContain('Almacenamiento');
    });

    it('sin impresora configurada o fuera de Android no imprime ni llama al plugin', async () => {
      expect(await create(true, { dataphone: true, printer: false }).print(receipt)).toEqual({ ok: false });
      expect(await create(false, { dataphone: true, printer: true }).print(receipt)).toEqual({ ok: false });
      expect(plugin.print).not.toHaveBeenCalled();
    });

    it('si la impresora falla devuelve ok false y no lanza', async () => {
      plugin.print.mockRejectedValue(new Error('Error al imprimir'));

      expect(await create(true, { dataphone: false, printer: true }).print(receipt)).toEqual({ ok: false });
    });
  });

  describe('printShiftClosure', () => {
    const ticket = { body: { shift: { id_shift: 7 }, data: { gen: { isl: 1 } } } };

    it('manda el ticket de cierre de turno al plugin', async () => {
      const printed = await create(true, { dataphone: false, printer: true }).printShiftClosure(ticket);

      expect(printed).toBe(true);
      expect(JSON.parse(plugin.printShiftClosureTicket.mock.calls[0][0].json)).toEqual(ticket);
    });

    it('sin impresora o si falla devuelve false', async () => {
      expect(await create(true, { dataphone: true, printer: false }).printShiftClosure(ticket)).toBe(false);

      plugin.printShiftClosureTicket.mockRejectedValue(new Error('x'));
      expect(await create(true, { dataphone: false, printer: true }).printShiftClosure(ticket)).toBe(false);
    });
  });
});

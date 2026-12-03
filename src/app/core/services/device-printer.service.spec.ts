import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Receipt } from '../models/receipt';
import { BluetoothPrinterService } from './bluetooth-printer.service';
import { DataphoneService } from './dataphone.service';
import { DevicePrinterService } from './device-printer.service';

const receipt: Receipt = {
  entity: 'recibo', method: 'CREATE', tipo: 1, copia: 0, is_vale: 0, provisional: false,
  data: {
    o: { ti: 'ESTACION DE SERVICIO', na: 'Norte' },
    general: { numero: '15', fecha: '2026-11-20', hora: '09:07' },
    cli: { n: 'CONSUMIDOR FINAL', d: '222222222222-7' }
  },
  isla: 1, posicion: 121, prod: [{ n: 'DIESEL', p: 10000, c: 2, v: 20000 }], sub_total: 20000, imp: 0, ret: 0, total: 20000, islero: 'ANA'
};

const ticket = {
  body: {
    shift: { id_shift: 'abc' },
    data: { gen: { ini: '2026-11-20 06:00', fin: '2026-11-20 14:00', isl: 1 }, surt: [], Tven: 100, Tcan: 0, Tpago: [], islero: 'ANA' }
  }
};

describe('DevicePrinterService', () => {
  const dataphone = { canPrint: signal(false), print: vi.fn(), printShiftClosure: vi.fn() };
  const bluetooth = { canPrint: signal(false), print: vi.fn() };
  let service: DevicePrinterService;
  const textsSent = () => bluetooth.print.mock.calls[0][0].map((line: { text: string }) => line.text);

  beforeEach(() => {
    dataphone.canPrint.set(false);
    dataphone.print.mockReset().mockResolvedValue({ ok: true });
    dataphone.printShiftClosure.mockReset().mockResolvedValue(true);
    bluetooth.canPrint.set(false);
    bluetooth.print.mockReset().mockResolvedValue({ ok: true });
    TestBed.configureTestingModule({
      providers: [{ provide: DataphoneService, useValue: dataphone }, { provide: BluetoothPrinterService, useValue: bluetooth }]
    });
    service = TestBed.inject(DevicePrinterService);
  });

  it('tiene impresora con la de Credibanco o con una Bluetooth', () => {
    expect(service.hasPrinter()).toBe(false);
    bluetooth.canPrint.set(true);
    expect(service.hasPrinter()).toBe(true);
    bluetooth.canPrint.set(false);
    dataphone.canPrint.set(true);
    expect(service.hasPrinter()).toBe(true);
  });

  describe('recibo', () => {
    it('la de Credibanco recibe el recibo tal cual y tiene prioridad', async () => {
      dataphone.canPrint.set(true);
      bluetooth.canPrint.set(true);

      expect(await service.printReceipt(receipt)).toEqual({ status: 'printed' });
      expect(dataphone.print).toHaveBeenCalledWith(receipt);
      expect(bluetooth.print).not.toHaveBeenCalled();
    });

    it('pasa el aviso de la de Credibanco (recibo sin QR por falta de permiso)', async () => {
      dataphone.canPrint.set(true);
      dataphone.print.mockResolvedValue({ ok: true, warning: 'sin QR' });

      expect(await service.printReceipt(receipt)).toEqual({ status: 'printed', warning: 'sin QR' });
    });

    it('si la de Credibanco falla lo dice', async () => {
      dataphone.canPrint.set(true);
      dataphone.print.mockResolvedValue({ ok: false });

      expect(await service.printReceipt(receipt)).toEqual({ status: 'failed', message: 'Verifica la impresora del equipo.' });
    });

    it('la Bluetooth recibe las líneas de la vista previa', async () => {
      bluetooth.canPrint.set(true);

      expect(await service.printReceipt(receipt)).toEqual({ status: 'printed' });
      expect(textsSent()).toContain('ESTACION DE SERVICIO');
    });

    it('si falla dice el motivo; sin impresora lo dice', async () => {
      bluetooth.canPrint.set(true);
      bluetooth.print.mockResolvedValue({ ok: false, message: 'No se pudo conectar.' });
      expect(await service.printReceipt(receipt)).toEqual({ status: 'failed', message: 'No se pudo conectar.' });

      bluetooth.canPrint.set(false);
      expect(await service.printReceipt(receipt)).toEqual({ status: 'no-printer' });
    });
  });

  describe('ticket de cierre', () => {
    it('en la de Credibanco lo manda al plugin tal cual', async () => {
      dataphone.canPrint.set(true);

      expect(await service.printShiftClosure(ticket)).toEqual({ status: 'printed' });
      expect(dataphone.printShiftClosure).toHaveBeenCalledWith(ticket);
    });

    it('en la Bluetooth lo imprime como líneas', async () => {
      bluetooth.canPrint.set(true);

      expect(await service.printShiftClosure(ticket)).toEqual({ status: 'printed' });
      expect(textsSent()).toEqual(expect.arrayContaining(['CIERRE DE TURNOS', 'abc']));
    });

    it('si falla dice el motivo; un ticket vacío no se manda; sin impresora no hace nada', async () => {
      dataphone.canPrint.set(true);
      dataphone.printShiftClosure.mockResolvedValue(false);
      expect(await service.printShiftClosure(ticket)).toEqual({ status: 'failed', message: 'Verifica la impresora del equipo.' });

      dataphone.canPrint.set(false);
      bluetooth.canPrint.set(true);
      expect(await service.printShiftClosure({})).toEqual({ status: 'failed', message: 'El ticket de cierre no trae datos para imprimir.' });
      expect(bluetooth.print).not.toHaveBeenCalled();

      bluetooth.canPrint.set(false);
      expect(await service.printShiftClosure(ticket)).toEqual({ status: 'no-printer' });
    });
  });
});

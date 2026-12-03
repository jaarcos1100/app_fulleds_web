import { TestBed } from '@angular/core/testing';
import { ModalController } from '@ionic/angular';
import { ReceiptPreviewDialogComponent } from '../../shared/dialogs/receipt-preview-dialog.component';
import { Receipt } from '../models/receipt';
import { BluetoothPrinterService } from './bluetooth-printer.service';
import { DataphoneService } from './dataphone.service';
import { PrintService } from './print.service';
import { ToastService } from './toast.service';

const receipt: Receipt = {
  entity: 'recibo', method: 'CREATE', tipo: 1, copia: 0, is_vale: 0, provisional: true,
  data: {
    o: { ti: 'ESTACION DE SERVICIO', na: 'Norte' },
    general: { numero: '', fecha: '2026-11-5', hora: '09:07' },
    cli: { n: 'CONSUMIDOR FINAL', d: '222222222222-7' },
    veh: { p: 'ABC123', k: 0 }
  },
  isla: 1, posicion: 121, prod: [{ n: 'DIESEL', p: 10000, c: 2, v: 20000 }], sub_total: 20000, imp: 0, ret: 0, total: 20000, islero: 'ANA'
};

describe('PrintService', () => {
  const modal = { present: vi.fn() };
  const modals = { create: vi.fn() };
  const toast = { presentToastError: vi.fn(), presentToastWarning: vi.fn() };
  /** La impresora de Credibanco: por defecto el equipo no la tiene (navegador o sin la opción activada). */
  const dataphone = { canPrint: vi.fn(), print: vi.fn(), printShiftClosure: vi.fn() };
  /** La impresora Bluetooth: por defecto no hay una configurada. */
  const bluetooth = { canPrint: vi.fn(), print: vi.fn() };
  let service: PrintService;

  beforeEach(() => {
    modal.present.mockReset().mockResolvedValue(undefined);
    modals.create.mockReset().mockResolvedValue(modal);
    toast.presentToastError.mockReset().mockResolvedValue(undefined);
    toast.presentToastWarning.mockReset().mockResolvedValue(undefined);
    dataphone.canPrint.mockReset().mockReturnValue(false);
    dataphone.print.mockReset().mockResolvedValue({ ok: true });
    dataphone.printShiftClosure.mockReset().mockResolvedValue(true);
    bluetooth.canPrint.mockReset().mockReturnValue(false);
    bluetooth.print.mockReset().mockResolvedValue({ ok: true });
    TestBed.configureTestingModule({
      providers: [
        { provide: ModalController, useValue: modals },
        { provide: ToastService, useValue: toast },
        { provide: DataphoneService, useValue: dataphone },
        { provide: BluetoothPrinterService, useValue: bluetooth }
      ]
    });
    service = TestBed.inject(PrintService);
  });

  it('con la impresora de Credibanco manda el recibo al plugin y no abre la vista previa', async () => {
    dataphone.canPrint.mockReturnValue(true);

    await service.print(receipt);

    expect(dataphone.print).toHaveBeenCalledWith(receipt);
    expect(modals.create).not.toHaveBeenCalled();
    expect(toast.presentToastError).not.toHaveBeenCalled();
  });

  it('si el recibo salió con una limitación (sin QR por el permiso) avisa cómo arreglarlo, sin abrir la vista previa', async () => {
    dataphone.canPrint.mockReturnValue(true);
    dataphone.print.mockResolvedValue({ ok: true, warning: 'Recibo impreso sin QR: activa el permiso.' });

    await service.print(receipt);

    expect(toast.presentToastWarning).toHaveBeenCalledWith('Recibo impreso sin QR: activa el permiso.');
    expect(toast.presentToastError).not.toHaveBeenCalled();
    expect(modals.create).not.toHaveBeenCalled();
  });

  it('sin impresora de Credibanco no llama al plugin', async () => {
    await service.print(receipt);

    expect(dataphone.print).not.toHaveBeenCalled();
    expect(modals.create).toHaveBeenCalled();
  });

  it('si la impresora falla avisa y muestra el recibo en pantalla para que no se pierda', async () => {
    dataphone.canPrint.mockReturnValue(true);
    dataphone.print.mockResolvedValue({ ok: false });

    await service.print(receipt);

    expect(toast.presentToastError).toHaveBeenCalledWith('No se pudo imprimir el recibo. Verifica la impresora del equipo.');
    expect(modals.create).toHaveBeenCalled();
    expect(modal.present).toHaveBeenCalled();
  });

  it('muestra el recibo en la vista previa con sus líneas', async () => {
    await service.print(receipt);

    expect(modals.create).toHaveBeenCalledWith(expect.objectContaining({ component: ReceiptPreviewDialogComponent }));
    const { componentProps } = modals.create.mock.calls[0][0];
    expect(componentProps.lines.map((line: { text: string }) => line.text)).toContain('COMPROBANTE PROVISIONAL');
    expect(modal.present).toHaveBeenCalled();
  });

  it('si no se puede mostrar, avisa y no lanza', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    modals.create.mockRejectedValue(new Error('sin pantalla'));

    await expect(service.print(receipt)).resolves.toBeUndefined();

    expect(toast.presentToastError).toHaveBeenCalledWith('No se pudo mostrar el recibo.');
  });

  describe('impresora Bluetooth', () => {
    it('sin la de Credibanco imprime en la Bluetooth las mismas líneas de la vista previa', async () => {
      bluetooth.canPrint.mockReturnValue(true);

      await service.print(receipt);

      expect(bluetooth.print).toHaveBeenCalledTimes(1);
      const lines = bluetooth.print.mock.calls[0][0].map((line: { text: string }) => line.text);
      expect(lines).toContain('COMPROBANTE PROVISIONAL');
      expect(dataphone.print).not.toHaveBeenCalled();
      expect(modals.create).not.toHaveBeenCalled();
    });

    it('la de Credibanco tiene prioridad sobre la Bluetooth', async () => {
      dataphone.canPrint.mockReturnValue(true);
      bluetooth.canPrint.mockReturnValue(true);

      await service.print(receipt);

      expect(dataphone.print).toHaveBeenCalled();
      expect(bluetooth.print).not.toHaveBeenCalled();
    });

    it('si la Bluetooth falla avisa el motivo y muestra el recibo en pantalla', async () => {
      bluetooth.canPrint.mockReturnValue(true);
      bluetooth.print.mockResolvedValue({ ok: false, message: 'El Bluetooth está apagado.' });

      await service.print(receipt);

      expect(toast.presentToastError).toHaveBeenCalledWith('No se pudo imprimir el recibo. El Bluetooth está apagado.');
      expect(modal.present).toHaveBeenCalled();
    });
  });
});

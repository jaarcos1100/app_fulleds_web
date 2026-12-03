import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ApiError } from '../api/api-error';
import { PrintProfileApiService } from '../api/print-profile-api.service';
import { SalesApiService } from '../api/sales-api.service';
import { ShiftApiService } from '../api/shift-api.service';
import { Hose, Island, InvoiceDetails } from '../models';
import { AuthService } from './auth.service';
import { ClientService } from './client.service';
import { NetworkService } from './network.service';
import { PrintProfileService } from './print-profile.service';
import { RestrictionService } from './restriction.service';
import { SalesService } from './sales.service';
import { ShiftService } from './shift.service';
import { SyncService } from './sync.service';
import { ToastService } from './toast.service';

const hose: Hose = { id: 121, key: 'hose-1', product: 'DIESEL', fuel: 'diesel', price: 11800 };
const island: Island = { id: 1, key: 'isle-1', name: 'Isla 1', info: '', pumps: [{ id: 100, key: 'pump-1', sides: [[hose], []] }] };
const details: InvoiceDetails = {
  client: { id: 'client-1', nit: '900123456', name: 'TRANSPORTES' },
  saleType: 'cupo',
  payment: 'Efectivo',
  paymentCode: 10,
  km: '',
  copies: 0
};

describe('SyncService', () => {
  let sync: SyncService;
  let sales: SalesService;
  let shifts: ShiftService;
  let network: NetworkService;
  const toast = { presentToast: vi.fn(), presentToastOk: vi.fn(), presentToastWarning: vi.fn(), presentToastError: vi.fn() };
  const salesApi = { createIsleSale: vi.fn(), createBasketSale: vi.fn() };
  const shiftApi = { open: vi.fn(), close: vi.fn() };
  const clients = { sync: vi.fn(), pendingCount: signal(0), serverClientFor: vi.fn() };
  const restrictions = { sync: vi.fn() };
  const printProfileApi = { get: vi.fn() };

  /** Autoriza y termina una venta de combustible en la isla elegida. */
  const addSale = (plaque = 'ABC123', client = details.client) => {
    const sale = sales.authorizeFuel(hose, plaque, '1', 20000);
    sales.complete(sale.id, { ...details, client });
    return sale;
  };

  beforeEach(async () => {
    localStorage.clear();
    Object.values(toast).forEach(fn => fn.mockClear());
    salesApi.createIsleSale.mockReset().mockResolvedValue(undefined);
    salesApi.createBasketSale.mockReset().mockResolvedValue(undefined);
    shiftApi.open.mockReset().mockResolvedValue({ _id: 'srv-shift' });
    shiftApi.close.mockReset().mockResolvedValue(undefined);
    clients.sync.mockReset().mockResolvedValue({ downloaded: 0, uploaded: 0 });
    clients.pendingCount.set(0);
    restrictions.sync.mockReset().mockResolvedValue(undefined);
    printProfileApi.get.mockReset().mockResolvedValue({ station: { name: 'Estación Norte' } });
    // como el servicio real: un cliente con id del servidor se usa tal cual; uno local solo si ya se subió (aquí, nunca)
    clients.serverClientFor.mockReset().mockImplementation(async (client: { id?: string }) => (client.id?.startsWith('local-') ? undefined : client));
    TestBed.configureTestingModule({
      providers: [
        { provide: ToastService, useValue: toast },
        { provide: SalesApiService, useValue: salesApi },
        { provide: ShiftApiService, useValue: shiftApi },
        { provide: ClientService, useValue: clients },
        { provide: RestrictionService, useValue: restrictions },
        { provide: PrintProfileApiService, useValue: printProfileApi }
      ]
    });
    network = TestBed.inject(NetworkService);
    network.set(true);
    const auth = TestBed.inject(AuthService);
    auth.session.set({ email: 'ana@x.co', name: 'Ana', token: 't', organizationId: 'org-1' });
    auth.selectIsland(island);
    sales = TestBed.inject(SalesService);
    shifts = TestBed.inject(ShiftService);
    await shifts.open(island);
    sync = TestBed.inject(SyncService);
    toast.presentToastOk.mockClear();
  });

  it('al iniciar con la sesión descarga todas las restricciones, y al volver la conexión solo lo que cambió', async () => {
    TestBed.flushEffects();
    expect(restrictions.sync).toHaveBeenCalledWith('org-1', true);

    restrictions.sync.mockClear();
    network.set(false);
    network.set(true);
    expect(restrictions.sync).toHaveBeenCalledWith('org-1');
  });

  it('al iniciar con la sesión y al volver la conexión baja los datos de impresión y los guarda en el equipo', async () => {
    TestBed.flushEffects();
    expect(printProfileApi.get).toHaveBeenCalledWith('org-1');
    await vi.waitFor(() => expect(TestBed.inject(PrintProfileService).profile()).toEqual({ station: { name: 'Estación Norte' } }));

    printProfileApi.get.mockClear();
    network.set(false);
    network.set(true);
    expect(printProfileApi.get).toHaveBeenCalledWith('org-1');
  });

  it('si no se pueden bajar los datos de impresión se sigue con los guardados', async () => {
    // la descarga del inicio de sesión ya terminó
    TestBed.flushEffects();
    await vi.waitFor(() => expect(TestBed.inject(PrintProfileService).profile()?.station.name).toBe('Estación Norte'));
    TestBed.inject(PrintProfileService).save('org-1', { station: { name: 'Guardada' } });
    printProfileApi.get.mockRejectedValue(new ApiError('NETWORK'));

    network.set(false);
    network.set(true);
    await new Promise(resolve => setTimeout(resolve));

    expect(TestBed.inject(PrintProfileService).profile()).toEqual({ station: { name: 'Guardada' } });
  });

  it('envía las ventas pendientes con el cliente y la placa, y las marca como enviadas', async () => {
    const sale = addSale('abc123');
    expect(sales.pendingSendCount()).toBe(1);

    await sync.sync();

    expect(salesApi.createIsleSale).toHaveBeenCalledTimes(1);
    expect(salesApi.createIsleSale).toHaveBeenCalledWith('org-1', expect.objectContaining({
      client_sale_id: sale.id, type_sale: 'CUPO', isle: 'isle-1', pump: 'pump-1', hose: 'hose-1', client: 'client-1', plaque: 'ABC123'
    }));
    expect(sales.byId(sale.id)?.synced).toBe(true);
    expect(sales.pendingSendCount()).toBe(0);
    expect(sync.syncing()).toBe(false);
    expect(toast.presentToastOk).toHaveBeenCalledWith('Datos sincronizados con la nube');
  });

  it('manda las ventas de la más antigua a la más nueva', async () => {
    const first = addSale('AAA111');
    const second = addSale('BBB222');
    sales.sales.update(list => list.map(s => (s.id === first.id ? { ...s, at: 1 } : { ...s, at: 2 })));

    await sync.sync();

    expect(salesApi.createIsleSale.mock.calls.map(c => c[1].plaque)).toEqual(['AAA111', 'BBB222']);
    expect(second.id).not.toBe(first.id);
  });

  it('no hace nada sin conexión', async () => {
    addSale();
    network.set(false);

    await sync.sync();

    expect(salesApi.createIsleSale).not.toHaveBeenCalled();
    expect(sales.pendingSendCount()).toBe(1);
  });

  it('no hace nada si no hay nada pendiente', async () => {
    shifts.closeCurrent();
    shiftApi.open.mockClear();
    await shifts.sync();
    toast.presentToastOk.mockClear();

    await sync.sync();

    expect(salesApi.createIsleSale).not.toHaveBeenCalled();
    expect(toast.presentToastOk).not.toHaveBeenCalled();
  });

  it('no lanza dos sincronizaciones a la vez', async () => {
    addSale();

    await Promise.all([sync.sync(), sync.sync()]);

    expect(salesApi.createIsleSale).toHaveBeenCalledTimes(1);
  });

  it('al recuperar la conexión sincroniza lo pendiente', async () => {
    addSale();
    network.set(false);

    network.set(true);
    await vi.waitFor(() => expect(sales.pendingSendCount()).toBe(0));

    expect(toast.presentToastOk).toHaveBeenCalledWith('Conexión recuperada');
  });

  it('avisa cuando se pierde la conexión', () => {
    network.set(false);
    expect(toast.presentToastWarning).toHaveBeenCalledWith('Modo sin conexión');
  });

  describe('cuando el servidor rechaza una venta', () => {
    it('la deja pendiente con el motivo, avisa y sigue con las demás', async () => {
      const rejected = addSale('AAA111');
      const accepted = addSale('BBB222');
      sales.sales.update(list => list.map(s => (s.id === rejected.id ? { ...s, at: 1 } : { ...s, at: 2 })));
      salesApi.createIsleSale
        .mockRejectedValueOnce(new ApiError('SALE_REJECTED', 'la placa no está registrada para ese cliente'))
        .mockResolvedValueOnce(undefined);

      await sync.sync();

      expect(sales.byId(rejected.id)).toMatchObject({ synced: false, syncError: 'la placa no está registrada para ese cliente' });
      expect(sales.byId(accepted.id)?.synced).toBe(true);
      expect(toast.presentToastWarning).toHaveBeenCalledWith(
        '1 venta(s) no se pudieron enviar: la placa no está registrada para ese cliente. Siguen pendientes.');
      expect(toast.presentToastOk).not.toHaveBeenCalledWith('Datos sincronizados con la nube');
    });

    it('un reintento que sí funciona borra el motivo', async () => {
      const sale = addSale();
      salesApi.createIsleSale.mockRejectedValueOnce(new ApiError('SALE_REJECTED', 'falta la placa'));
      await sync.sync();
      expect(sales.byId(sale.id)?.syncError).toBe('falta la placa');

      await sync.sync();

      expect(sales.byId(sale.id)).toMatchObject({ synced: true, syncError: undefined });
    });
  });

  it('si se cae la conexión se corta, deja el resto pendiente, dice por qué y no avisa que se sincronizó', async () => {
    addSale('AAA111');
    addSale('BBB222');
    salesApi.createIsleSale.mockRejectedValue(new ApiError('NETWORK'));

    await sync.sync();

    expect(salesApi.createIsleSale).toHaveBeenCalledTimes(1);
    expect(sales.pendingSendCount()).toBe(2);
    expect(toast.presentToastOk).not.toHaveBeenCalledWith('Datos sincronizados con la nube');
    expect(toast.presentToastWarning).toHaveBeenCalledWith('No fue posible conectar con el servidor.');
    expect(sync.stopReason()).toMatchObject({ code: 'NETWORK' });
  });

  it('una venta a un cliente creado en el equipo espera a que se suba; las demás se envían', async () => {
    const waiting = addSale('AAA111', { id: 'local-1', nit: '123456789', name: 'Ana', pending: true });
    addSale('BBB222');

    await sync.sync();

    expect(salesApi.createIsleSale).toHaveBeenCalledTimes(1);
    expect(sales.byId(waiting.id)?.synced).toBe(false);
  });

  it('los clientes se suben antes que las ventas', async () => {
    const order: string[] = [];
    clients.sync.mockImplementation(async () => void order.push('clientes'));
    salesApi.createIsleSale.mockImplementation(async () => void order.push('venta'));
    addSale();

    await sync.sync();

    expect(order).toEqual(['clientes', 'venta']);
  });

  it('una venta hecha en una isla de ejemplo (sin ids del servidor) se marca con el motivo y no se envía', async () => {
    const sale = addSale();
    sales.sales.update(list => list.map(s => ({ ...s, hoseKey: undefined })));

    await sync.sync();

    expect(salesApi.createIsleSale).not.toHaveBeenCalled();
    expect(sales.byId(sale.id)?.syncError).toContain('isla de ejemplo');
  });

  describe('con el turno', () => {
    it('manda las ventas del turno antes de cerrarlo, y el cierre va al final', async () => {
      const order: string[] = [];
      salesApi.createIsleSale.mockImplementation(async () => void order.push('venta'));
      shiftApi.close.mockImplementation(async () => void order.push('cierre'));
      addSale();
      shifts.closeCurrent();

      await sync.sync();

      expect(order).toEqual(['venta', 'cierre']);
      expect(shiftApi.close).toHaveBeenCalledWith('org-1', 'srv-shift');
    });

    it('si el servidor rechaza abrir el turno, avisa y no envía las ventas', async () => {
      TestBed.resetTestingModule();
      // un turno abierto sin conexión que el servidor rechaza al reconectar
      localStorage.clear();
      TestBed.configureTestingModule({
        providers: [
          { provide: ToastService, useValue: toast },
          { provide: SalesApiService, useValue: salesApi },
          { provide: ShiftApiService, useValue: shiftApi },
          { provide: ClientService, useValue: clients },
          { provide: RestrictionService, useValue: restrictions },
          { provide: PrintProfileApiService, useValue: printProfileApi }
        ]
      });
      const net = TestBed.inject(NetworkService);
      net.set(false);
      const auth = TestBed.inject(AuthService);
      auth.session.set({ email: 'ana@x.co', name: 'Ana', token: 't', organizationId: 'org-1' });
      auth.selectIsland(island);
      // un turno que quedó solo en el equipo (abierto sin conexión antes de que abrir exigiera internet)
      TestBed.inject(ShiftService)['update'](list => [...list, {
        clientId: 'local-shift', email: 'ana@x.co', organizationId: 'org-1', islandId: island.id, islandKey: island.key,
        islandName: island.name, openedAt: Date.now()
      }]);
      const offlineSales = TestBed.inject(SalesService);
      const sale = offlineSales.authorizeFuel(hose, 'ABC123', '1', 20000);
      offlineSales.complete(sale.id, details);
      shiftApi.open.mockRejectedValue(new ApiError('ISLE_BUSY', 'La isla está ocupada por Luis.'));
      salesApi.createIsleSale.mockClear();
      const offlineSync = TestBed.inject(SyncService);
      toast.presentToastError.mockClear();

      net.set(true);
      await vi.waitFor(() => expect(toast.presentToastError).toHaveBeenCalled());
      await offlineSync.sync();

      expect(toast.presentToastError).toHaveBeenCalledWith('No se pudo registrar el turno de Isla 1: La isla está ocupada por Luis.');
      expect(salesApi.createIsleSale).not.toHaveBeenCalled();
    });
  });

  describe('ventas de canastilla', () => {
    const ITEM = '64b7f0a2c3d4e5f607182931';
    const addBasket = (id = ITEM, saleDetails: InvoiceDetails = details) => {
      const sale = sales.createBasketSale([{ id, name: 'Agua', price: 2500, tax: 0, qty: 2 }], 'ABC123', 5000);
      sales.complete(sale.id, saleDetails);
      return sale;
    };

    it('se envían por la ruta de canastilla, con los artículos y su cantidad', async () => {
      salesApi.createBasketSale.mockResolvedValue({ number: 'POS4' });
      const sale = addBasket();

      await sync.sync();

      expect(salesApi.createBasketSale).toHaveBeenCalledWith('org-1', expect.objectContaining({
        client_sale_id: sale.id, isle: 'isle-1', plaque: 'ABC123', items: [{ item: ITEM, quantity: 2 }]
      }));
      expect(salesApi.createIsleSale).not.toHaveBeenCalled();
      expect(sales.byId(sale.id)).toMatchObject({ synced: true, invoice: { number: 'POS4' } });
    });

    it('van en el mismo envío que las de combustible, cada una por su ruta', async () => {
      addSale();
      addBasket();

      await sync.sync();

      expect(salesApi.createIsleSale).toHaveBeenCalledTimes(1);
      expect(salesApi.createBasketSale).toHaveBeenCalledTimes(1);
      expect(sales.pendingSendCount()).toBe(0);
    });

    it('si el servidor rechaza por stock, queda pendiente con el motivo y no frena a las demás', async () => {
      salesApi.createBasketSale.mockRejectedValue(new ApiError('SALE_REJECTED', 'no alcanza el stock de Agua (quedan 1)'));
      const basket = addBasket();
      const fuel = addSale();

      await sync.sync();

      expect(sales.byId(basket.id)).toMatchObject({ synced: false, syncError: 'no alcanza el stock de Agua (quedan 1)' });
      expect(sales.byId(fuel.id)?.synced).toBe(true);
      expect(toast.presentToastWarning).toHaveBeenCalledWith(expect.stringContaining('no alcanza el stock de Agua'));
    });

    it('si no hay respuesta del servidor se corta y se reintenta después', async () => {
      salesApi.createBasketSale.mockRejectedValue(new ApiError('NETWORK'));
      const basket = addBasket();

      await sync.sync();

      expect(sales.byId(basket.id)).toMatchObject({ synced: false });
      expect(sales.byId(basket.id)?.syncError).toBeUndefined();
    });

    it('una venta con productos que no vienen del servidor queda pendiente con el motivo, sin enviarse', async () => {
      const basket = addBasket('1');

      await sync.sync();

      expect(salesApi.createBasketSale).not.toHaveBeenCalled();
      expect(sales.byId(basket.id)?.syncError).toContain('productos o isla de ejemplo');
    });

    it('la factura electrónica con conexión se emite de una vez por la ruta de canastilla', async () => {
      salesApi.createBasketSale.mockResolvedValue({ number: 'FE3' });
      const sale = sales.createBasketSale([{ id: ITEM, name: 'Agua', price: 2500, tax: 0, qty: 2 }], 'ABC123', 5000);

      const result = await sync.emitNow(sale, { ...details, saleType: 'fe' });

      expect(result).toEqual({ status: 'issued', invoice: { number: 'FE3' } });
      expect(salesApi.createBasketSale).toHaveBeenCalledWith('org-1', expect.objectContaining({ type_sale: 'ELECTRONICA' }));
      expect(salesApi.createIsleSale).not.toHaveBeenCalled();
    });
  });

  describe('emitir una factura de una vez', () => {
    const open = () => sales.authorizeFuel(hose, 'ABC123', '1', 20000);
    const fe: InvoiceDetails = { ...details, saleType: 'fe' };

    it('la envía y devuelve el número de factura, sin guardar nada', async () => {
      salesApi.createIsleSale.mockResolvedValue({ number: 'FE9' });
      const sale = open();

      const result = await sync.emitNow(sale, fe);

      expect(result).toEqual({ status: 'issued', invoice: { number: 'FE9' } });
      expect(salesApi.createIsleSale).toHaveBeenCalledWith('org-1', expect.objectContaining({
        type_sale: 'ELECTRONICA', client: 'client-1', plaque: 'ABC123'
      }));
      expect(sales.byId(sale.id)?.status).toBe('open');
    });

    it('si el cliente se creó en el equipo y ya se subió, usa el del servidor', async () => {
      salesApi.createIsleSale.mockResolvedValue(undefined);
      clients.serverClientFor.mockResolvedValue({ id: 'srv-1', nit: '123', name: 'ANA' });

      await sync.emitNow(open(), { ...fe, client: { id: 'local-9', nit: '123', name: 'ANA' } });

      expect(salesApi.createIsleSale).toHaveBeenCalledWith('org-1', expect.objectContaining({ client: 'srv-1' }));
    });

    it('una venta que quedó con el id local de un cliente que ya se subió se envía con el del servidor', async () => {
      const sale = addSale('abc123', { id: 'local-9', nit: '123', name: 'ANA' });
      clients.serverClientFor.mockResolvedValue({ id: 'srv-1', nit: '123', name: 'ANA' });

      await sync.sync();

      expect(salesApi.createIsleSale).toHaveBeenCalledWith('org-1', expect.objectContaining({ client: 'srv-1' }));
      expect(sales.byId(sale.id)).toMatchObject({ synced: true, client: { id: 'srv-1' } });
    });

    it('si el cliente aún no está en el servidor, queda en cola sin enviar', async () => {
      const result = await sync.emitNow(open(), { ...fe, client: { id: 'local-9', nit: '123', name: 'ANA' } });

      expect(result).toEqual({ status: 'queued' });
      expect(salesApi.createIsleSale).not.toHaveBeenCalled();
    });

    it('si la DIAN la rechaza devuelve el motivo', async () => {
      salesApi.createIsleSale.mockRejectedValue(new ApiError('SALE_REJECTED', 'la DIAN no aceptó la factura electrónica: NIT inválido'));

      expect(await sync.emitNow(open(), fe)).toEqual({
        status: 'rejected', reason: 'la DIAN no aceptó la factura electrónica: NIT inválido'
      });
    });

    it('si no hay respuesta del servidor queda en cola', async () => {
      salesApi.createIsleSale.mockRejectedValue(new ApiError('NETWORK'));

      expect(await sync.emitNow(open(), fe)).toEqual({ status: 'queued' });
    });

    it('sin conexión queda en cola sin intentar nada', async () => {
      network.set(false);

      expect(await sync.emitNow(open(), fe)).toEqual({ status: 'queued' });
      expect(salesApi.createIsleSale).not.toHaveBeenCalled();
    });

    it('antes de enviarla espera a que termine la sincronización en curso', async () => {
      let finish!: () => void;
      clients.sync.mockImplementationOnce(() => new Promise(resolve => (finish = () => resolve({ downloaded: 0, uploaded: 0 }))));
      addSale(); // algo pendiente para que la sincronización arranque
      const first = sync.sync();
      salesApi.createIsleSale.mockClear();
      const emitted = sync.emitNow(open(), fe);
      await Promise.resolve();

      expect(salesApi.createIsleSale).not.toHaveBeenCalled();
      finish();
      await first;
      await emitted;

      expect(salesApi.createIsleSale).toHaveBeenCalled();
    });
  });
});

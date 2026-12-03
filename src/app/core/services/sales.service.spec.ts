import { TestBed } from '@angular/core/testing';
import { MOCK_ISLANDS } from '../data/mock-catalog';
import { Hose, InvoiceDetails } from '../models';
import { AuthService } from './auth.service';
import { SalesService } from './sales.service';

const diesel: Hose = { id: 121, product: 'DIESEL', fuel: 'diesel', price: 11800 }; // $11.800 por galón
const gasolina: Hose = { id: 122, product: 'GASOLINA', fuel: 'gasolina', price: 15200 }; // $15.200 por galón

const details: InvoiceDetails = {
  client: { nit: '222222222222', name: 'CONSUMIDOR FINAL' },
  saleType: 'pos',
  payment: 'Efectivo',
  paymentCode: 10,
  km: '',
  copies: 1
};

describe('SalesService', () => {
  let sales: SalesService;

  const create = () => {
    TestBed.resetTestingModule();
    sales = TestBed.inject(SalesService);
  };

  beforeEach(() => {
    localStorage.clear();
    create();
    TestBed.inject(AuthService).selectIsland(MOCK_ISLANDS[0]);
  });

  describe('autorizar combustible', () => {
    it('por dinero calcula el volumen', () => {
      const sale = sales.authorizeFuel(diesel, 'ABC123', '1', 50000);

      expect(sale.total).toBe(50000);
      expect(sale.volume).toBeCloseTo(50000 / 11800, 3);
      expect(sale.price).toBe(11800);
      expect(sale.status).toBe('open');
      expect(sale.island).toBe(MOCK_ISLANDS[0].id);
    });

    it('por volumen calcula el total', () => {
      const sale = sales.authorizeFuel(gasolina, 'ABC123', '2', 10);

      expect(sale.volume).toBe(10);
      expect(sale.total).toBe(152000);
    });

    it('por dinero, el valor es exactamente el que escribió el islero y el volumen sale del precio', () => {
      const sale = sales.authorizeFuel(diesel, 'ABC123', '1', 50000);

      expect(sale.total).toBe(50000);
      expect(sale.volume).toBe(Math.round((50000 / diesel.price) * 1000) / 1000);
      expect(sale.mode).toBe('1');
    });

    it('deja la manguera marcada con su venta abierta y la deja como venta actual', () => {
      const sale = sales.authorizeFuel(diesel, 'ABC123', '1', 20000);

      expect(sales.openByHose()[121]).toBe(sale.id);
      expect(sales.current()?.id).toBe(sale.id);
    });

    it('cada venta recibe un id distinto', () => {
      const a = sales.authorizeFuel(diesel, 'ABC123', '1', 20000);
      const b = sales.authorizeFuel(gasolina, 'ABC123', '1', 20000);
      expect(a.id).not.toBe(b.id);
    });
  });

  describe('facturar', () => {
    it('completa la venta, libera la manguera y queda pendiente de sincronizar', () => {
      const sale = sales.authorizeFuel(diesel, 'ABC123', '1', 20000);

      sales.complete(sale.id, details);

      const done = sales.byId(sale.id);
      expect(done?.status).toBe('done');
      expect(done?.payment).toBe('Efectivo');
      expect(done?.printed).toBe(true);
      expect(done?.synced).toBe(false);
      expect(sales.openByHose()[121]).toBeUndefined();
      expect(sales.currentSaleId()).toBeNull();
      expect(sales.pendingCount()).toBe(1);
    });

    it('printed es false si no se imprimió ninguna copia', () => {
      const sale = sales.authorizeFuel(diesel, 'ABC123', '1', 20000);
      sales.complete(sale.id, { ...details, copies: 0 });
      expect(sales.byId(sale.id)?.printed).toBe(false);
    });

    it('una venta abierta no cuenta como pendiente de sincronizar', () => {
      sales.authorizeFuel(diesel, 'ABC123', '1', 20000);
      expect(sales.pendingCount()).toBe(0);
    });

    it('al imprimir se guarda terminada pero sigue como venta en curso (para copias y cobro)', async () => {
      const sale = sales.authorizeFuel(diesel, 'ABC123', '1', 20000);

      sales.complete(sale.id, details, true);

      expect(sales.byId(sale.id)?.status).toBe('done');
      expect(sales.openByHose()[121]).toBeUndefined();
      expect(sales.current()?.id).toBe(sale.id);
      // y queda así aunque se recargue la app
      create();
      await sales.init();
      expect(sales.byId(sale.id)?.status).toBe('done');
      expect(sales.openByHose()[121]).toBeUndefined();
    });

    it('anota las copias impresas después de terminarla', () => {
      const sale = sales.authorizeFuel(diesel, 'ABC123', '1', 20000);
      sales.complete(sale.id, { ...details, copies: 0 }, true);

      sales.setCopies(sale.id, 2);

      expect(sales.byId(sale.id)).toMatchObject({ copies: 2, printed: true });
    });
  });

  describe('canastilla', () => {
    it('crea la venta con los productos', () => {
      const lines = [{ id: 'a1', name: 'Agua', price: 2000, tax: 0.19, qty: 2 }];
      const sale = sales.createBasketSale(lines, 'XYZ987', 4760);

      expect(sale.type).toBe('basket');
      expect(sale.items).toEqual([{ id: 'a1', name: 'Agua', price: 2000, tax: 0.19, qty: 2 }]);
      expect(sale.total).toBe(4760);
    });

    it('guarda la isla del servidor para poder enviarla ligada al turno', () => {
      TestBed.inject(AuthService).selectIsland({ id: 1, key: 'isle-1', name: 'Isla 1', info: '', pumps: [] });

      const sale = sales.createBasketSale([{ id: 'a1', name: 'Agua', price: 2000, tax: 0, qty: 1 }], 'XYZ987', 2000);

      expect(sale.isleKey).toBe('isle-1');
    });
  });

  it('cambia la placa de una venta', () => {
    const sale = sales.authorizeFuel(diesel, 'ABC123', '1', 20000);
    sales.changePlaque(sale.id, 'ZZZ999');
    expect(sales.byId(sale.id)?.plaque).toBe('ZZZ999');
  });

  it('markSynced marca una venta como enviada y borra el motivo de un rechazo anterior', () => {
    const done = sales.authorizeFuel(diesel, 'ABC123', '1', 20000);
    sales.complete(done.id, details);
    const other = sales.authorizeFuel(gasolina, 'ABC123', '1', 20000);
    sales.complete(other.id, details);
    sales.setSyncError(done.id, 'la placa no está registrada');
    expect(sales.byId(done.id)?.syncError).toBe('la placa no está registrada');
    expect(sales.pendingSendCount()).toBe(2);

    sales.markSynced(done.id);

    expect(sales.byId(done.id)).toMatchObject({ synced: true, syncError: undefined });
    expect(sales.byId(other.id)?.synced).toBe(false);
    expect(sales.pendingCount()).toBe(1);
    expect(sales.pendingSendCount()).toBe(1);
  });

  it('pendingSendCount no cuenta las ventas abiertas, pero sí las de canastilla terminadas', () => {
    sales.authorizeFuel(diesel, 'ABC123', '1', 20000);
    const basket = sales.createBasketSale([{ id: 'a1', name: 'Agua', price: 2000, tax: 0, qty: 1 }], 'XYZ987', 2000);
    sales.complete(basket.id, details);

    expect(sales.pendingCount()).toBe(1);
    expect(sales.pendingSendCount()).toBe(1);
  });

  it('al autorizar guarda los identificadores del servidor, el modo y el turno, para poder enviar la venta', () => {
    TestBed.inject(AuthService).selectIsland({
      id: 1, key: 'isle-1', name: 'Isla 1', info: '',
      pumps: [{ id: 100, key: 'pump-1', sides: [[{ id: 121, key: 'hose-1', product: 'DIESEL', fuel: 'diesel', price: 11800 }], []] }]
    });

    const sale = sales.authorizeFuel({ id: 121, key: 'hose-1', product: 'DIESEL', fuel: 'diesel', price: 11800 }, 'ABC123', '2', 5);

    expect(sale).toMatchObject({ isleKey: 'isle-1', pumpKey: 'pump-1', hoseKey: 'hose-1', mode: '2' });
  });

  it('replaceClientId cambia el cliente del equipo por el del servidor solo en las ventas que lo usaban', () => {
    const a = sales.authorizeFuel(diesel, 'AAA111', '1', 20000);
    sales.complete(a.id, { ...details, client: { id: 'local-1', nit: '123456789', name: 'Ana', pending: true } });
    const b = sales.authorizeFuel(diesel, 'BBB222', '1', 20000);
    sales.complete(b.id, details);
    expect(sales.usesClient('local-1')).toBe(true);

    sales.replaceClientId('local-1', { id: 'srv-1', nit: '123456789', name: 'Ana' });

    expect(sales.byId(a.id)?.client).toEqual({ id: 'srv-1', nit: '123456789', name: 'Ana' });
    expect(sales.byId(b.id)?.client?.nit).toBe('222222222222');
    expect(sales.usesClient('local-1')).toBe(false);
  });

  it('el histórico solo trae ventas terminadas del tipo pedido, la más reciente primero', () => {
    const first = sales.authorizeFuel(diesel, 'AAA111', '1', 20000);
    sales.complete(first.id, details);
    const second = sales.authorizeFuel(gasolina, 'BBB222', '1', 30000);
    sales.complete(second.id, details);
    sales.authorizeFuel(diesel, 'CCC333', '1', 10000); // abierta: no aparece
    const basket = sales.createBasketSale([{ id: 'a1', name: 'Agua', price: 2000, tax: 0, qty: 1 }], 'DDD444', 2000);
    sales.complete(basket.id, details);

    expect(sales.history('fuel').map(s => s.plaque)).toEqual(['BBB222', 'AAA111']);
    expect(sales.history('basket').map(s => s.plaque)).toEqual(['DDD444']);
  });

  it('las ventas y las mangueras abiertas sobreviven a recargar la app', async () => {
    const sale = sales.authorizeFuel(diesel, 'ABC123', '1', 20000);

    create();
    await sales.init();

    expect(sales.byId(sale.id)?.plaque).toBe('ABC123');
    expect(sales.openByHose()[121]).toBe(sale.id);
  });
});

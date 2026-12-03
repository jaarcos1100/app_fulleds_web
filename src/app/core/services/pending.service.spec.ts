import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Hose, InvoiceDetails, Shift } from '../models';
import { ClientService } from './client.service';
import { PendingService } from './pending.service';
import { SalesService } from './sales.service';
import { ShiftService } from './shift.service';

const hose: Hose = { id: 121, product: 'DIESEL', fuel: 'diesel', price: 11800 };
const details: InvoiceDetails = {
  client: { id: 'c-1', nit: '900123456', name: 'TRANSPORTES' }, saleType: 'fe', payment: 'Efectivo', paymentCode: 10, km: '', copies: 0
};
const shift = (changes: Partial<Shift> = {}): Shift => ({
  clientId: 's-1', email: 'a@x.co', organizationId: 'org-1', islandId: 1, islandKey: 'isle-1', islandName: 'Isla 1', openedAt: 1_700_000_000_000, ...changes
});

describe('PendingService', () => {
  // SalesService también pregunta por el turno actual al registrar una venta
  const shifts = { pendingShifts: signal<Shift[]>([]), current: () => undefined };
  const clients = { pendingList: signal<{ localId: string; name: string; nit: string; error?: string }[]>([]) };
  let pending: PendingService;
  let sales: SalesService;

  const addSale = (changes: Partial<InvoiceDetails> = {}) => {
    const sale = sales.authorizeFuel(hose, 'ABC123', '1', 20000);
    sales.complete(sale.id, { ...details, ...changes });
    return sale;
  };

  beforeEach(() => {
    localStorage.clear();
    shifts.pendingShifts.set([]);
    clients.pendingList.set([]);
    TestBed.configureTestingModule({
      providers: [{ provide: ShiftService, useValue: shifts }, { provide: ClientService, useValue: clients }]
    });
    sales = TestBed.inject(SalesService);
    pending = TestBed.inject(PendingService);
  });

  it('sin nada guardado no hay pendientes', () => {
    expect(pending.items()).toEqual([]);
    expect(pending.count()).toBe(0);
    expect(pending.rejectedCount()).toBe(0);
  });

  it('lista turnos, clientes y ventas, en el orden en que se envían', () => {
    addSale();
    clients.pendingList.set([{ localId: 'local-1', name: 'Ana Ruiz', nit: '123456' }]);
    shifts.pendingShifts.set([shift()]);

    expect(pending.items().map(item => item.kind)).toEqual(['shift', 'client', 'sale']);
    expect(pending.count()).toBe(3);
  });

  it.each([
    [{}, 'Abrir turno · Isla 1'],
    [{ serverId: 'srv' }, 'Cerrar turno · Isla 1'],
    [{ closedAt: 1_700_000_100_000 }, 'Abrir y cerrar turno · Isla 1']
  ])('describe el turno pendiente %j', (changes, title) => {
    shifts.pendingShifts.set([shift(changes)]);

    expect(pending.items()[0].title).toBe(title);
  });

  it('una venta muestra producto, placa, valor, cliente y tipo', () => {
    addSale();

    const [item] = pending.items();
    expect(item.title).toBe('DIESEL · ABC123');
    expect(item.detail).toContain('$20.000');
    expect(item.detail).toContain('TRANSPORTES');
    expect(item.detail).toContain('Factura electrónica');
    expect(item.error).toBeUndefined();
  });

  it('una venta rechazada muestra el motivo y cuenta como rechazada', () => {
    const sale = addSale();
    sales.setSyncError(sale.id, 'la DIAN no aceptó la factura electrónica');

    expect(pending.items()[0].error).toBe('la DIAN no aceptó la factura electrónica');
    expect(pending.rejectedCount()).toBe(1);
    expect(pending.count()).toBe(1);
  });

  it('una venta de un cliente aún sin subir dice que espera a su cliente', () => {
    addSale({ client: { id: 'local-9', nit: '123', name: 'ANA' } });

    expect(pending.items()[0].detail).toContain('Espera a que se suba su cliente');
  });

  it('una venta ya enviada no aparece', () => {
    const sale = addSale();
    sales.markSynced(sale.id);

    expect(pending.items()).toEqual([]);
  });

  it('un cliente rechazado muestra el motivo', () => {
    clients.pendingList.set([{ localId: 'local-1', name: 'Ana Ruiz', nit: '123456', error: 'Ya existe un cliente con ese documento.' }]);

    expect(pending.items()[0]).toMatchObject({ kind: 'client', title: 'Ana Ruiz', error: 'Ya existe un cliente con ese documento.' });
    expect(pending.rejectedCount()).toBe(1);
  });

  it('una venta de canastilla pendiente se muestra como venta y cuenta por enviar', () => {
    const basket = sales.createBasketSale([{ id: 'a1', name: 'Agua', price: 2000, tax: 0, qty: 1 }], 'XYZ987', 2000);
    sales.complete(basket.id, details);

    expect(pending.items()).toHaveLength(1);
    expect(pending.items()[0]).toMatchObject({ kind: 'sale', title: 'Canastilla · XYZ987' });
    expect(pending.count()).toBe(1);
  });

  it('una venta de canastilla rechazada muestra el motivo', () => {
    const basket = sales.createBasketSale([{ id: 'a1', name: 'Agua', price: 2000, tax: 0, qty: 1 }], 'XYZ987', 2000);
    sales.complete(basket.id, details);
    sales.setSyncError(basket.id, 'no alcanza el stock de Agua (quedan 1)');

    expect(pending.items()[0]).toMatchObject({ kind: 'sale', error: 'no alcanza el stock de Agua (quedan 1)' });
    expect(pending.rejectedCount()).toBe(1);
  });
});

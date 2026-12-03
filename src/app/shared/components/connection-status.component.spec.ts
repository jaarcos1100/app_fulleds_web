import { TestBed } from '@angular/core/testing';
import { Hose, InvoiceDetails } from '../../core/models';
import { NetworkService } from '../../core/services/network.service';
import { SalesService } from '../../core/services/sales.service';
import { SyncService } from '../../core/services/sync.service';
import { fakeModal, setup, textOf } from '../../../testing/component-test';
import { SyncPanelDialogComponent } from '../dialogs/sync-panel-dialog.component';
import { ConnectionStatusComponent } from './connection-status.component';

const hose: Hose = { id: 121, product: 'DIESEL', fuel: 'diesel', price: 11800 };
const details: InvoiceDetails = {
  client: { nit: '222222222222', name: 'CONSUMIDOR FINAL' }, saleType: 'pos', payment: 'Efectivo', paymentCode: 10, km: '', copies: 0
};

describe('ConnectionStatusComponent', () => {
  const sync = { sync: vi.fn().mockResolvedValue(undefined), syncing: vi.fn().mockReturnValue(false) };

  const create = () => {
    const ctx = setup(ConnectionStatusComponent, [{ provide: SyncService, useValue: sync }]);
    const network = TestBed.inject(NetworkService);
    network.set(true);
    ctx.fixture.detectChanges();
    return { ...ctx, network, sales: TestBed.inject(SalesService) };
  };
  const addPendingSale = (sales: SalesService) => {
    const sale = sales.authorizeFuel(hose, 'ABC123', '1', 20000);
    sales.complete(sale.id, details);
  };

  beforeEach(() => {
    localStorage.clear();
    sync.sync.mockClear();
    sync.syncing.mockReturnValue(false);
  });

  it('muestra "En línea" cuando hay conexión', () => {
    const { fixture } = create();
    expect(textOf(fixture.nativeElement.querySelector('.pill'))).toBe('En línea');
    expect(fixture.nativeElement.querySelector('.statusbar').classList).not.toContain('offline');
  });

  it('muestra "Sin conexión" cuando no la hay', () => {
    const { fixture, network } = create();
    network.set(false);
    fixture.detectChanges();

    expect(textOf(fixture.nativeElement.querySelector('.pill'))).toBe('Sin conexión');
    expect(fixture.nativeElement.querySelector('.statusbar').classList).toContain('offline');
  });

  it('tocar el indicador de conexión no la cambia: solo informa', () => {
    const { fixture, network } = create();

    (fixture.nativeElement.querySelector('.pill.status') as HTMLElement).click();

    expect(network.online()).toBe(true);
  });

  it('no muestra pendientes cuando no hay ventas por sincronizar', () => {
    const { fixture } = create();
    expect(fixture.nativeElement.querySelector('.pill.sync')).toBeNull();
  });

  it('muestra cuántas ventas están pendientes, en singular y plural', () => {
    const { fixture, sales } = create();

    addPendingSale(sales);
    fixture.detectChanges();
    expect(textOf(fixture.nativeElement.querySelector('.pill.sync'))).toContain('1 pendiente');
    expect(textOf(fixture.nativeElement.querySelector('.pill.sync'))).not.toContain('pendientes');

    addPendingSale(sales);
    fixture.detectChanges();
    expect(textOf(fixture.nativeElement.querySelector('.pill.sync'))).toContain('2 pendientes');
  });

  it('tocar los pendientes abre el panel de sincronización', async () => {
    const { fixture, sales, stubs } = create();
    const modal = fakeModal('cancel');
    stubs.modal.create.mockResolvedValue(modal);
    addPendingSale(sales);
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('.pill.sync') as HTMLElement).click();

    await vi.waitFor(() => expect(modal.present).toHaveBeenCalled());
    expect(stubs.modal.create).toHaveBeenCalledWith(expect.objectContaining({ component: SyncPanelDialogComponent }));
  });

  it('si el servidor rechazó algo, el indicador lo señala', () => {
    const { fixture, sales } = create();
    addPendingSale(sales);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.pill.sync.rejected')).toBeNull();

    sales.setSyncError(sales.sales()[0].id, 'la placa no está registrada para ese cliente');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.pill.sync.rejected')).not.toBeNull();
  });

  it('la venta de canastilla también cuenta como pendiente porque se envía al servidor', () => {
    const { fixture, sales } = create();
    const basket = sales.createBasketSale([{ id: 'agua-1', name: 'Agua', price: 2000, tax: 0, qty: 1 }], 'XYZ987', 2000);
    sales.complete(basket.id, details);
    fixture.detectChanges();

    expect(textOf(fixture.nativeElement.querySelector('.pill.sync'))).toContain('1 pendiente');
  });

  it('mientras sincroniza lo indica', () => {
    const { fixture, sales } = create();
    addPendingSale(sales);
    sync.syncing.mockReturnValue(true);
    fixture.detectChanges();

    expect(textOf(fixture.nativeElement.querySelector('.pill.sync'))).toContain('Sincronizando');
  });
});

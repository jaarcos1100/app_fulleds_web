import { TestBed } from '@angular/core/testing';
import { Hose, InvoiceDetails } from '../../core/models';
import { AuthService } from '../../core/services/auth.service';
import { HoseReadingsService } from '../../core/services/hose-readings.service';
import { SalesService } from '../../core/services/sales.service';
import { ShiftService } from '../../core/services/shift.service';
import { SyncService } from '../../core/services/sync.service';
import { setup, textOf } from '../../../testing/component-test';
import { ExitDialogComponent } from './exit-dialog.component';

const hose: Hose = { id: 121, product: 'DIESEL', fuel: 'diesel', price: 11800 };
const details: InvoiceDetails = {
  client: { nit: '222222222222', name: 'CONSUMIDOR FINAL' }, saleType: 'pos', payment: 'Efectivo', paymentCode: 10, km: '', copies: 0
};

describe('ExitDialogComponent', () => {
  beforeEach(() => localStorage.clear());

  it('indica que todo está sincronizado', () => {
    const { fixture } = setup(ExitDialogComponent);
    fixture.detectChanges();

    expect(textOf(fixture.nativeElement)).toContain('Todas las ventas están sincronizadas.');
  });

  it('avisa cuántas ventas están sin sincronizar', () => {
    const { fixture } = setup(ExitDialogComponent);
    const sales = TestBed.inject(SalesService);
    const sale = sales.authorizeFuel(hose, 'ABC123', '1', 20000);
    sales.complete(sale.id, details);
    fixture.detectChanges();

    expect(textOf(fixture.nativeElement)).toContain('Hay 1 venta(s) sin sincronizar');
  });

  it('recuerda que para cambiar de isla hay que cerrar sesión', () => {
    const { fixture } = setup(ExitDialogComponent);
    fixture.detectChanges();

    expect(textOf(fixture.nativeElement)).toContain('Para cambiar de isla debes cerrar sesión.');
  });

  it('cerrar sesión borra la sesión y va al login', async () => {
    const { fixture, stubs } = setup(ExitDialogComponent);
    const auth = TestBed.inject(AuthService);
    await auth.login('islero@fullcolombia.com', '123456');

    await fixture.componentInstance.logout();

    expect(auth.session()).toBeNull();
    expect(stubs.modal.dismiss).toHaveBeenCalled();
    expect(stubs.nav.navigateRoot).toHaveBeenCalledWith('/login');
  });

  /** La sincronización simulada: sin nada pendiente ni motivo de parada. */
  const sync = { syncAndWait: vi.fn().mockResolvedValue(undefined), stopReason: () => undefined };

  /** Un turno abierto y ya registrado en el servidor para ese usuario: sin él, cerrar sesión no tiene turno que cerrar. */
  const openShift = () => TestBed.inject(ShiftService)['update'](list => [...list, {
    clientId: 'shift-1', email: 'islero@fullcolombia.com', organizationId: 'org-1', islandId: 1, islandKey: 'isle-1',
    islandName: 'Isla 1', openedAt: Date.now(), serverId: 'srv-1'
  }]);

  it('cerrar sesión pide las lecturas finales y las pasa al cierre del turno', async () => {
    const readings = { askFinal: vi.fn().mockResolvedValue({ 121: 1012.5 }) };
    const { fixture } = setup(ExitDialogComponent, [
      { provide: HoseReadingsService, useValue: readings },
      { provide: SyncService, useValue: sync }
    ]);
    const close = vi.spyOn(TestBed.inject(ShiftService), 'closeCurrent');
    await TestBed.inject(AuthService).login('islero@fullcolombia.com', '123456');
    openShift();

    await fixture.componentInstance.logout();

    expect(close).toHaveBeenCalledWith({ 121: 1012.5 });
  });

  it('si el islero cancela las lecturas no se cierra el turno ni la sesión', async () => {
    const readings = { askFinal: vi.fn().mockResolvedValue(undefined) };
    const { fixture, stubs } = setup(ExitDialogComponent, [
      { provide: HoseReadingsService, useValue: readings },
      { provide: SyncService, useValue: sync }
    ]);
    const close = vi.spyOn(TestBed.inject(ShiftService), 'closeCurrent');
    const auth = TestBed.inject(AuthService);
    await auth.login('islero@fullcolombia.com', '123456');
    openShift();

    await fixture.componentInstance.logout();

    expect(close).not.toHaveBeenCalled();
    expect(auth.session()).not.toBeNull();
    expect(stubs.nav.navigateRoot).not.toHaveBeenCalled();
  });

  it('cancelar cierra el diálogo sin cerrar la sesión', async () => {
    const { fixture, stubs } = setup(ExitDialogComponent);
    const auth = TestBed.inject(AuthService);
    await auth.login('islero@fullcolombia.com', '123456');

    fixture.componentInstance.cancel();

    expect(auth.session()).not.toBeNull();
    expect(stubs.modal.dismiss).toHaveBeenCalled();
    expect(stubs.nav.navigateRoot).not.toHaveBeenCalled();
  });
});

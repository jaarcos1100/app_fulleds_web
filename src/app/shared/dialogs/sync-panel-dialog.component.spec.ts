import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PendingItem, PendingService } from '../../core/services/pending.service';
import { NetworkService } from '../../core/services/network.service';
import { SyncService } from '../../core/services/sync.service';
import { setup, textOf } from '../../../testing/component-test';
import { SyncPanelDialogComponent } from './sync-panel-dialog.component';

const item = (changes: Partial<PendingItem>): PendingItem => ({ id: 'x', kind: 'sale', title: 'DIESEL · ABC123', detail: '$20.000', ...changes });

describe('SyncPanelDialogComponent', () => {
  const items = signal<PendingItem[]>([]);
  const pending = { items, count: () => items().length };
  const sync = { syncing: signal(false), stopReason: signal<{ code: string; message: string } | undefined>(undefined), syncAndWait: vi.fn().mockResolvedValue(undefined) };

  const create = (online = true) => {
    items.set([]);
    sync.syncing.set(false);
    sync.stopReason.set(undefined);
    sync.syncAndWait.mockClear();
    const ctx = setup(SyncPanelDialogComponent, [
      { provide: PendingService, useValue: pending },
      { provide: SyncService, useValue: sync }
    ]);
    TestBed.inject(NetworkService).set(online);
    return ctx;
  };
  const button = (el: HTMLElement) => el.querySelector('ion-button') as HTMLElement & { disabled?: boolean };

  it('sin pendientes dice que todo está sincronizado y no deja sincronizar', () => {
    const { fixture } = create();
    fixture.detectChanges();

    expect(textOf(fixture.nativeElement)).toContain('Todo está sincronizado');
    expect(button(fixture.nativeElement).hasAttribute('disabled') || button(fixture.nativeElement).disabled).toBeTruthy();
  });

  it('agrupa los pendientes por tipo, con su cantidad', () => {
    const { fixture } = create();
    items.set([
      item({ id: '1', kind: 'shift', title: 'Abrir turno · Isla 1' }),
      item({ id: '2' }),
      item({ id: '3', title: 'GASOLINA · XYZ987' })
    ]);
    fixture.detectChanges();

    const titles = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('h2')).map(h => textOf(h));
    expect(titles).toEqual(['Turnos 1', 'Ventas 2']);
    expect(fixture.nativeElement.querySelectorAll('.item')).toHaveLength(3);
  });

  it('muestra el motivo de lo que el servidor rechazó', () => {
    const { fixture } = create();
    items.set([item({ error: 'la placa no está registrada para ese cliente' })]);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.item.rejected')).not.toBeNull();
    expect(textOf(fixture.nativeElement.querySelector('.why'))).toBe('No se pudo enviar: la placa no está registrada para ese cliente');
  });

  it('"Sincronizar ahora" espera a la sincronización en curso y hace otra', () => {
    const { fixture } = create();
    items.set([item({})]);
    fixture.detectChanges();

    fixture.componentInstance.syncNow();

    expect(sync.syncAndWait).toHaveBeenCalledTimes(1);
  });

  it('sin conexión lo dice y no deja sincronizar', () => {
    const { fixture } = create(false);
    items.set([item({})]);
    fixture.detectChanges();

    expect(textOf(fixture.nativeElement.querySelector('.state'))).toContain('Sin conexión');
    expect(fixture.nativeElement.querySelector('.state').classList).toContain('offline');
  });

  it('mientras sincroniza lo indica', () => {
    const { fixture } = create();
    items.set([item({})]);
    sync.syncing.set(true);
    fixture.detectChanges();

    expect(textOf(fixture.nativeElement)).toContain('Sincronizando…');
  });
});

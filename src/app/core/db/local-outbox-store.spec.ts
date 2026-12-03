import { TestBed } from '@angular/core/testing';
import { Sale, Shift } from '../models';
import { LocalOutboxStore } from './local-outbox-store';

const sale = (id: string, changes: Partial<Sale> = {}): Sale => ({
  id, type: 'fuel', product: 'DIESEL', plaque: 'ABC123', total: 20000, status: 'open', synced: false, at: 1, island: 1, ...changes
});
const shift = (clientId: string, changes: Partial<Shift> = {}): Shift => ({
  clientId, email: 'ana@x.co', organizationId: 'org-1', islandId: 1, islandName: 'Isla 1', openedAt: 1, ...changes
});

describe('LocalOutboxStore', () => {
  let store: LocalOutboxStore;

  beforeEach(() => {
    localStorage.clear();
    store = TestBed.inject(LocalOutboxStore);
  });

  it('sin nada guardado devuelve listas vacías', async () => {
    expect(await store.loadSales()).toEqual({ sales: [], openByHose: {} });
    expect(await store.loadShifts()).toEqual([]);
  });

  it('guarda ventas nuevas al final y reemplaza las que ya estaban, en su lugar', async () => {
    await store.saveSales([sale('a'), sale('b')]);
    await store.saveSales([sale('a', { status: 'done' }), sale('c')]);

    const { sales } = await store.loadSales();
    expect(sales.map(s => [s.id, s.status])).toEqual([['a', 'done'], ['b', 'open'], ['c', 'open']]);
  });

  it('guarda las mangueras abiertas', async () => {
    await store.saveOpenByHose({ 121: 'a' });
    expect((await store.loadSales()).openByHose).toEqual({ 121: 'a' });
  });

  it('guarda y borra turnos', async () => {
    await store.saveShifts([shift('s1'), shift('s2')], []);
    await store.saveShifts([shift('s2', { serverId: 'srv' })], ['s1']);

    expect(await store.loadShifts()).toEqual([shift('s2', { serverId: 'srv' })]);
  });

  it('usa las mismas claves que las versiones anteriores (lo guardado antes se sigue leyendo)', async () => {
    localStorage.setItem('eds.sales', JSON.stringify([sale('vieja')]));
    localStorage.setItem('eds.shifts', JSON.stringify([shift('viejo')]));

    expect((await store.loadSales()).sales.map(s => s.id)).toEqual(['vieja']);
    expect((await store.loadShifts()).map(s => s.clientId)).toEqual(['viejo']);
  });

  it('datos con otro formato se tratan como vacíos', async () => {
    localStorage.setItem('eds.sales', JSON.stringify({ no: 'es lista' }));
    localStorage.setItem('eds.openByHose', JSON.stringify(['x']));

    expect(await store.loadSales()).toEqual({ sales: [], openByHose: {} });
  });
});

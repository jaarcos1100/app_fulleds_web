import { TestBed } from '@angular/core/testing';
import { MOCK_ISLANDS } from '../data/mock-catalog';
import { StationSnapshot } from '../models';
import { LocalStationStore } from './local-station-store';

const snapshot = (organizationId: string, fetchedAt = 1000): StationSnapshot => ({ organizationId, islands: MOCK_ISLANDS, fetchedAt });

describe('LocalStationStore', () => {
  let store: LocalStationStore;

  beforeEach(() => {
    localStorage.clear();
    store = TestBed.inject(LocalStationStore);
  });

  it('no hay nada guardado al principio', async () => {
    expect(await store.load('org-1')).toBeNull();
  });

  it('guarda y lee las islas de una organización', async () => {
    await store.save(snapshot('org-1'));
    expect(await store.load('org-1')).toEqual(snapshot('org-1'));
  });

  it('cada organización tiene lo suyo: no se mezclan', async () => {
    await store.save(snapshot('org-1', 1));
    await store.save(snapshot('org-2', 2));

    expect((await store.load('org-1'))?.fetchedAt).toBe(1);
    expect((await store.load('org-2'))?.fetchedAt).toBe(2);
    expect(await store.load('org-3')).toBeNull();
  });

  it('volver a guardar reemplaza lo anterior', async () => {
    await store.save(snapshot('org-1', 1));
    await store.save({ ...snapshot('org-1', 2), islands: [] });

    expect(await store.load('org-1')).toEqual({ organizationId: 'org-1', islands: [], fetchedAt: 2 });
  });

  it.each([
    ['sin lista de islas', { 'org-1': { organizationId: 'org-1', fetchedAt: 1 } }],
    ['sin fecha', { 'org-1': { organizationId: 'org-1', islands: [] } }],
    ['un texto suelto (formato antiguo)', { 'org-1': 'abc' }],
    ['una lista', ['x']],
    ['null', null]
  ])('ignora datos con formato inválido: %s', async (_name, stored) => {
    localStorage.setItem('eds.station', JSON.stringify(stored));
    expect(await store.load('org-1')).toBeNull();
    await expect(store.save(snapshot('org-1'))).resolves.toBeUndefined();
    expect(await store.load('org-1')).toEqual(snapshot('org-1'));
  });
});

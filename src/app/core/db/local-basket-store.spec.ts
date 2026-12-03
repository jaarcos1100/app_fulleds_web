import { TestBed } from '@angular/core/testing';
import { SAMPLE_BASKET } from '../../../testing/basket-fixtures';
import { BasketSnapshot } from '../models';
import { LocalBasketStore } from './local-basket-store';

const snapshot = (organizationId: string, fetchedAt = 1000): BasketSnapshot => ({ organizationId, products: SAMPLE_BASKET, fetchedAt });

describe('LocalBasketStore', () => {
  let store: LocalBasketStore;

  beforeEach(() => {
    localStorage.clear();
    store = TestBed.inject(LocalBasketStore);
  });

  it('no hay nada guardado al principio', async () => {
    expect(await store.load('org-1')).toBeNull();
  });

  it('guarda y lee el catálogo de una organización', async () => {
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
    await store.save({ ...snapshot('org-1', 2), products: [] });

    expect(await store.load('org-1')).toEqual({ organizationId: 'org-1', products: [], fetchedAt: 2 });
  });

  it.each([
    ['sin lista de productos', { 'org-1': { organizationId: 'org-1', fetchedAt: 1 } }],
    ['sin fecha', { 'org-1': { organizationId: 'org-1', products: [] } }],
    ['un texto suelto (formato antiguo)', { 'org-1': 'abc' }],
    ['una lista', ['x']],
    ['null', null]
  ])('ignora datos con formato inválido: %s', async (_name, stored) => {
    localStorage.setItem('eds.basket', JSON.stringify(stored));
    expect(await store.load('org-1')).toBeNull();
    await expect(store.save(snapshot('org-1'))).resolves.toBeUndefined();
    expect(await store.load('org-1')).toEqual(snapshot('org-1'));
  });
});

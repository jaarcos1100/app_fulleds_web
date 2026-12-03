import { TestBed } from '@angular/core/testing';
import { SAMPLE_BASKET } from '../../../testing/basket-fixtures';
import { SqliteBasketStore } from './sqlite-basket-store';
import { SqliteDatabase } from './sqlite-database.service';

/** No hay SQLite real en las pruebas (solo existe en el teléfono): se comprueba el SQL, los parámetros y la lectura de filas. */
describe('SqliteBasketStore', () => {
  let db: { query: ReturnType<typeof vi.fn>; run: ReturnType<typeof vi.fn> };
  let store: SqliteBasketStore;

  beforeEach(() => {
    db = { query: vi.fn().mockResolvedValue([]), run: vi.fn().mockResolvedValue(undefined) };
    TestBed.configureTestingModule({ providers: [{ provide: SqliteDatabase, useValue: db }] });
    store = TestBed.inject(SqliteBasketStore);
  });

  it('guarda los productos como JSON, con su organización y fecha', async () => {
    await store.save({ organizationId: 'org-1', products: SAMPLE_BASKET, fetchedAt: 1234 });

    const [sql, values] = db.run.mock.calls[0];
    expect(sql).toBe('INSERT OR REPLACE INTO basket (organization_id, data, fetched_at) VALUES (?, ?, ?)');
    expect(values).toEqual(['org-1', JSON.stringify(SAMPLE_BASKET), 1234]);
  });

  it('busca por organización con parámetro (no concatena el id en el SQL)', async () => {
    await store.load("org' OR '1'='1");

    const [sql, values] = db.query.mock.calls[0];
    expect(sql).toBe('SELECT data, fetched_at FROM basket WHERE organization_id = ?');
    expect(values).toEqual(["org' OR '1'='1"]);
  });

  it('lee el catálogo guardado', async () => {
    db.query.mockResolvedValue([{ data: JSON.stringify(SAMPLE_BASKET), fetched_at: 1234 }]);
    expect(await store.load('org-1')).toEqual({ organizationId: 'org-1', products: SAMPLE_BASKET, fetchedAt: 1234 });
  });

  it('sin fila no hay nada guardado', async () => {
    expect(await store.load('org-1')).toBeNull();
  });

  it.each([
    ['JSON dañado', '{no es json'],
    ['un valor que no es una lista', JSON.stringify({ a: 1 })]
  ])('datos inválidos (%s) se tratan como que no hay nada guardado', async (_name, data) => {
    db.query.mockResolvedValue([{ data, fetched_at: 1 }]);
    expect(await store.load('org-1')).toBeNull();
  });
});

import { TestBed } from '@angular/core/testing';
import { MOCK_ISLANDS } from '../data/mock-catalog';
import { SqliteDatabase } from './sqlite-database.service';
import { SqliteStationStore } from './sqlite-station-store';

/** No hay SQLite real en las pruebas (solo existe en el teléfono): se comprueba el SQL, los parámetros y la lectura de filas. */
describe('SqliteStationStore', () => {
  let db: { query: ReturnType<typeof vi.fn>; run: ReturnType<typeof vi.fn> };
  let store: SqliteStationStore;

  beforeEach(() => {
    db = { query: vi.fn().mockResolvedValue([]), run: vi.fn().mockResolvedValue(undefined) };
    TestBed.configureTestingModule({ providers: [{ provide: SqliteDatabase, useValue: db }] });
    store = TestBed.inject(SqliteStationStore);
  });

  it('guarda las islas como JSON, con su organización y fecha', async () => {
    await store.save({ organizationId: 'org-1', islands: MOCK_ISLANDS, fetchedAt: 1234 });

    const [sql, values] = db.run.mock.calls[0];
    expect(sql).toBe('INSERT OR REPLACE INTO station (organization_id, data, fetched_at) VALUES (?, ?, ?)');
    expect(values).toEqual(['org-1', JSON.stringify(MOCK_ISLANDS), 1234]);
  });

  it('busca por organización con parámetro (no concatena el id en el SQL)', async () => {
    await store.load("org' OR '1'='1");

    const [sql, values] = db.query.mock.calls[0];
    expect(sql).toBe('SELECT data, fetched_at FROM station WHERE organization_id = ?');
    expect(values).toEqual(["org' OR '1'='1"]);
  });

  it('lee las islas guardadas', async () => {
    db.query.mockResolvedValue([{ data: JSON.stringify(MOCK_ISLANDS), fetched_at: 1234 }]);
    expect(await store.load('org-1')).toEqual({ organizationId: 'org-1', islands: MOCK_ISLANDS, fetchedAt: 1234 });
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

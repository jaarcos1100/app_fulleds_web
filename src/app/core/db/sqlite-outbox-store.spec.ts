import { TestBed } from '@angular/core/testing';
import { Sale, Shift } from '../models';
import { SqliteDatabase } from './sqlite-database.service';
import { SqliteOutboxStore } from './sqlite-outbox-store';

const sale = (id: string, changes: Partial<Sale> = {}): Sale => ({
  id, type: 'fuel', product: 'DIESEL', plaque: 'ABC123', total: 20000, status: 'open', synced: false, at: 100, island: 1, ...changes
});
const shift = (clientId: string, changes: Partial<Shift> = {}): Shift => ({
  clientId, email: 'ana@x.co', organizationId: 'org-1', islandId: 1, islandName: 'Isla 1', openedAt: 50, ...changes
});

type Statement = { statement: string; values?: unknown[] };

/** No hay SQLite real en las pruebas (solo existe en el teléfono): se comprueba el SQL, los parámetros y la lectura de filas. */
describe('SqliteOutboxStore', () => {
  let db: { query: ReturnType<typeof vi.fn>; run: ReturnType<typeof vi.fn>; runBatch: ReturnType<typeof vi.fn> };
  let store: SqliteOutboxStore;
  /** Filas que devuelve cada consulta, según la tabla. */
  let rows: { sale: unknown[]; shift: unknown[]; state: Record<string, string> };
  const batches = (): Statement[][] => db.runBatch.mock.calls.map(call => call[0] as Statement[]);

  beforeEach(() => {
    localStorage.clear();
    rows = { sale: [], shift: [], state: { localStorageImported: '1' } };
    db = {
      query: vi.fn(async (sql: string, values: unknown[] = []) => {
        if (sql.includes('FROM sale')) {
          return rows.sale;
        }
        if (sql.includes('FROM shift')) {
          return rows.shift;
        }
        const data = rows.state[values[0] as string];
        return data === undefined ? [] : [{ data }];
      }),
      run: vi.fn().mockResolvedValue(undefined),
      runBatch: vi.fn().mockResolvedValue(undefined)
    };
    TestBed.configureTestingModule({ providers: [{ provide: SqliteDatabase, useValue: db }] });
    store = TestBed.inject(SqliteOutboxStore);
  });

  describe('guardar', () => {
    it('cada venta es una fila con su id, el JSON y la fecha; si ya existe solo cambia el JSON (conserva su orden)', async () => {
      const a = sale('a');
      await store.saveSales([a]);

      const [[statement]] = batches();
      expect(statement.statement).toBe(
        'INSERT INTO sale (id, data, at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data');
      expect(statement.values).toEqual(['a', JSON.stringify(a), 100]);
    });

    it('sin ventas que guardar no escribe nada', async () => {
      await store.saveSales([]);
      await store.saveShifts([], []);
      expect(db.runBatch).not.toHaveBeenCalled();
    });

    it('turnos: borra los quitados y guarda los cambiados en una sola transacción', async () => {
      const s2 = shift('s2');
      await store.saveShifts([s2], ['s1']);

      expect(batches()[0]).toEqual([
        { statement: 'DELETE FROM shift WHERE client_id = ?', values: ['s1'] },
        {
          statement: 'INSERT INTO shift (client_id, data, opened_at) VALUES (?, ?, ?) ON CONFLICT(client_id) DO UPDATE SET data = excluded.data',
          values: ['s2', JSON.stringify(s2), 50]
        }
      ]);
    });

    it('las mangueras abiertas van como JSON en el estado del equipo', async () => {
      await store.saveOpenByHose({ 121: 'a' });
      expect(db.run).toHaveBeenCalledWith('INSERT OR REPLACE INTO app_state (key, data) VALUES (?, ?)', ['openByHose', '{"121":"a"}']);
    });

    it('escribe de una en una y en orden, aunque una escritura falle', async () => {
      const order: string[] = [];
      let finishFirst: () => void = () => undefined;
      db.runBatch
        .mockImplementationOnce(() => new Promise<void>(resolve => (finishFirst = () => { order.push('primera'); resolve(); })))
        .mockImplementationOnce(async () => { order.push('segunda'); throw new Error('disco lleno'); })
        .mockImplementationOnce(async () => { order.push('tercera'); });

      const first = store.saveSales([sale('a')]);
      const second = store.saveSales([sale('a', { status: 'done' })]);
      const third = store.saveSales([sale('b')]);
      await vi.waitFor(() => expect(db.runBatch).toHaveBeenCalledTimes(1));
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(db.runBatch).toHaveBeenCalledTimes(1); // la segunda espera a que termine la primera
      finishFirst();

      await first;
      await expect(second).rejects.toThrow('disco lleno');
      await third;
      expect(order).toEqual(['primera', 'segunda', 'tercera']);
    });
  });

  describe('cargar', () => {
    it('lee las ventas en el orden en que se crearon y las mangueras abiertas', async () => {
      rows.sale = [{ data: JSON.stringify(sale('a')) }, { data: JSON.stringify(sale('b')) }];
      rows.state['openByHose'] = '{"121":"b"}';

      expect(await store.loadSales()).toEqual({ sales: [sale('a'), sale('b')], openByHose: { 121: 'b' } });
      expect(db.query).toHaveBeenCalledWith('SELECT data FROM sale ORDER BY at, rowid');
    });

    it('una fila dañada se salta sin perder las demás', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      rows.sale = [{ data: '{no es json' }, { data: JSON.stringify(sale('b')) }, { data: '"texto"' }];
      rows.state['openByHose'] = '{roto';

      expect(await store.loadSales()).toEqual({ sales: [sale('b')], openByHose: {} });
    });

    it('lee los turnos en el orden en que se abrieron', async () => {
      rows.shift = [{ data: JSON.stringify(shift('s1')) }];

      expect(await store.loadShifts()).toEqual([shift('s1')]);
      expect(db.query).toHaveBeenCalledWith('SELECT data FROM shift ORDER BY opened_at, rowid');
    });
  });

  describe('lo que dejaron en localStorage las versiones anteriores', () => {
    beforeEach(() => {
      delete rows.state['localStorageImported'];
      localStorage.setItem('eds.sales', JSON.stringify([sale('vieja'), { sin: 'id' }]));
      localStorage.setItem('eds.shifts', JSON.stringify([shift('viejo')]));
      localStorage.setItem('eds.openByHose', JSON.stringify({ 121: 'vieja' }));
    });

    it('se pasa a la base en una sola transacción sin pisar lo que ya esté, y después se borra de localStorage', async () => {
      await store.loadSales();

      const [imported] = batches();
      expect(imported.map(s => s.statement)).toEqual([
        'INSERT OR IGNORE INTO sale (id, data, at) VALUES (?, ?, ?)',
        'INSERT OR IGNORE INTO shift (client_id, data, opened_at) VALUES (?, ?, ?)',
        'INSERT OR IGNORE INTO app_state (key, data) VALUES (?, ?)',
        'INSERT OR REPLACE INTO app_state (key, data) VALUES (?, ?)'
      ]);
      expect(imported[0].values?.[0]).toBe('vieja');
      expect(imported[3].values?.[0]).toBe('localStorageImported');
      expect(localStorage.getItem('eds.sales')).toBeNull();
      expect(localStorage.getItem('eds.shifts')).toBeNull();
      expect(localStorage.getItem('eds.openByHose')).toBeNull();
    });

    it('se hace una sola vez aunque se carguen ventas y turnos a la vez', async () => {
      await Promise.all([store.loadSales(), store.loadShifts()]);
      expect(db.runBatch).toHaveBeenCalledTimes(1);
    });

    it('si la base falla, localStorage queda intacto y se reintenta la próxima vez', async () => {
      db.runBatch.mockRejectedValueOnce(new Error('sin espacio'));

      await expect(store.loadSales()).rejects.toThrow('sin espacio');
      expect(localStorage.getItem('eds.sales')).not.toBeNull();

      await store.loadSales();
      expect(db.runBatch).toHaveBeenCalledTimes(2);
      expect(localStorage.getItem('eds.sales')).toBeNull();
    });

    it('ya importado, no lo vuelve a hacer', async () => {
      rows.state['localStorageImported'] = '1';
      await store.loadSales();
      expect(db.runBatch).not.toHaveBeenCalled();
      expect(localStorage.getItem('eds.sales')).not.toBeNull();
    });
  });
});

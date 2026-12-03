import { TestBed } from '@angular/core/testing';
import { ClientDraft } from '../models';
import { SqliteClientStore } from './sqlite-client-store';
import { SqliteDatabase } from './sqlite-database.service';

const draft: ClientDraft = {
  names: 'Ana', last_name: 'Ruiz', email: 'ana@x.co', type_nit: 'CEDULA', nit: '123456789', phone: '3001234567',
  digitVerification: 1, location: 'loc-1', address: 'Calle 1 # 2-3'
};

/** No hay SQLite real en las pruebas (solo existe en el teléfono): se comprueba el SQL, los parámetros y la lectura de filas. */
describe('SqliteClientStore', () => {
  let db: { query: ReturnType<typeof vi.fn>; run: ReturnType<typeof vi.fn>; runBatch: ReturnType<typeof vi.fn> };
  let store: SqliteClientStore;

  beforeEach(() => {
    db = { query: vi.fn().mockResolvedValue([]), run: vi.fn().mockResolvedValue(undefined), runBatch: vi.fn().mockResolvedValue(undefined) };
    TestBed.configureTestingModule({ providers: [{ provide: SqliteDatabase, useValue: db }] });
    store = TestBed.inject(SqliteClientStore);
  });

  describe('syncState', () => {
    it('sin fila: nunca se descargó', async () => {
      expect(await store.syncState('org-1')).toEqual({ fetchedAt: null, version: 0 });
    });

    it('lee la fecha y la versión', async () => {
      db.query.mockResolvedValue([{ fetched_at: 99, version: 7 }]);
      expect(await store.syncState('org-1')).toEqual({ fetchedAt: 99, version: 7 });
    });
  });

  describe('saveDownloaded', () => {
    it('descarga completa: en una sola transacción borra solo los del servidor, inserta y anota la versión', async () => {
      await store.saveDownloaded('org-1', [
        { id: 'c1', nit: '900123456', name: 'PÉREZ Y CÍA' },
        { nit: '1', name: 'sin id: no se puede usar en una venta' }
      ], { version: 7, fetchedAt: 1234 }, true);

      expect(db.runBatch).toHaveBeenCalledTimes(1);
      const statements = db.runBatch.mock.calls[0][0];
      expect(statements).toHaveLength(3);
      expect(statements[0]).toEqual({ statement: 'DELETE FROM client WHERE organization_id = ? AND pending = 0', values: ['org-1'] });
      expect(statements[1].values).toEqual(['c1', 'org-1', '900123456', 'PÉREZ Y CÍA', '900123456 perez y cia', 0]);
      expect(statements[2].statement).toContain('ON CONFLICT(organization_id) DO UPDATE SET version = excluded.version');
      expect(statements[2].values).toEqual(['org-1', 1234, 7]);
    });

    it('solo cambios: no borra nada', async () => {
      await store.saveDownloaded('org-1', [{ id: 'c1', nit: '1', name: 'A' }], { version: 8, fetchedAt: 1 }, false);
      const statements = db.runBatch.mock.calls[0][0];
      expect(statements).toHaveLength(2);
      expect(statements[0].statement).toContain('INSERT OR REPLACE INTO client');
    });
  });

  describe('búsqueda', () => {
    it('busca con parámetros, sin tildes ni mayúsculas, limita los resultados y marca los pendientes', async () => {
      db.query.mockResolvedValue([
        { id: 'c1', nit: 900123456, name: 'PÉREZ Y CÍA', pending: 0 },
        { id: 'local-1', nit: 5, name: 'PÉREZ NUEVO', pending: 1 }
      ]);

      const found = await store.search('org-1', "  PÉREZ' ", 30);

      const [sql, values] = db.query.mock.calls[0];
      expect(sql).toContain('FROM client WHERE organization_id = ? AND search LIKE ?');
      expect(sql).toContain('LIMIT ?');
      expect(values).toEqual(['org-1', "%perez'%", 30]);
      expect(found).toEqual([
        { id: 'c1', nit: '900123456', name: 'PÉREZ Y CÍA' },
        { id: 'local-1', nit: '5', name: 'PÉREZ NUEVO', pending: true }
      ]);
    });

    it('los comodines de LIKE escritos por el usuario se buscan tal cual', async () => {
      await store.search('org-1', '100%_x', 10);
      expect(db.query.mock.calls[0][1][1]).toBe('%100\\%\\_x%');
    });

    it('findByNit solo mira a los que ya están en el servidor', async () => {
      db.query.mockResolvedValue([{ id: 'c1', nit: 123, name: 'A', pending: 0 }]);
      expect((await store.findByNit('org-1', '123'))?.id).toBe('c1');
      expect(db.query.mock.calls[0][0]).toContain('pending = 0');
    });
  });

  describe('clientes creados en el equipo', () => {
    it('se guardan en las dos tablas, en una transacción, con un id propio', async () => {
      const client = await store.addPending('org-1', draft);

      expect(client).toMatchObject({ nit: '123456789', name: 'Ana Ruiz', pending: true });
      expect(client.id).toMatch(/^local-/);
      const [clientRow, pendingRow] = db.runBatch.mock.calls[0][0];
      expect(clientRow.values).toEqual([client.id, 'org-1', '123456789', 'Ana Ruiz', '123456789 ana ruiz', 1]);
      expect(pendingRow.statement).toContain('INSERT INTO client_pending');
      expect(JSON.parse(pendingRow.values[2])).toEqual(draft);
    });

    it('lee los pendientes y salta los que tienen datos dañados', async () => {
      db.query.mockResolvedValue([
        { local_id: 'local-1', data: JSON.stringify(draft), error: 'mal' },
        { local_id: 'local-2', data: '{no es json', error: null }
      ]);
      expect(await store.listPending('org-1')).toEqual([{ localId: 'local-1', draft, error: 'mal' }]);
    });

    it('resolverlo cambia al del equipo por el del servidor, también en sus placas, en una transacción', async () => {
      await store.resolvePending('org-1', 'local-1', { id: 'srv-1', nit: '123456789', name: 'Ana Ruiz' });

      const statements = db.runBatch.mock.calls[0][0];
      expect(statements[0]).toEqual({ statement: 'UPDATE OR IGNORE plate_client SET client_id = ? WHERE client_id = ?', values: ['srv-1', 'local-1'] });
      expect(statements[1]).toEqual({ statement: 'DELETE FROM plate_client WHERE client_id = ?', values: ['local-1'] });
      expect(statements[2]).toEqual({ statement: 'DELETE FROM client WHERE id = ?', values: ['local-1'] });
      expect(statements[3]).toEqual({ statement: 'DELETE FROM client_pending WHERE local_id = ?', values: ['local-1'] });
      expect(statements[4].values).toEqual(['srv-1', 'org-1', '123456789', 'Ana Ruiz', '123456789 ana ruiz', 0]);
    });

    it('anota el motivo del rechazo', async () => {
      await store.setPendingError('local-1', 'correo inválido');
      expect(db.run).toHaveBeenCalledWith('UPDATE client_pending SET error = ? WHERE local_id = ?', ['correo inválido', 'local-1']);
    });
  });

  describe('placas', () => {
    it('lee los clientes de la placa uniendo con la tabla de clientes', async () => {
      db.query.mockResolvedValue([{ id: 'c1', nit: 900, name: 'A', pending: 0 }, { id: 'local-1', nit: 5, name: 'B', pending: 1 }]);

      const found = await store.plateClients('org-1', 'ABC123');

      const [sql, values] = db.query.mock.calls[0];
      expect(sql).toContain('FROM plate_client p JOIN client c ON c.id = p.client_id');
      expect(values).toEqual(['org-1', 'ABC123']);
      expect(found).toEqual([{ id: 'c1', nit: '900', name: 'A' }, { id: 'local-1', nit: '5', name: 'B', pending: true }]);
    });

    it('guardar lo que dice el servidor reemplaza los clientes de la placa y guarda a los clientes, en una transacción', async () => {
      await store.savePlateClients('org-1', 'ABC123', [{ id: 'c1', nit: '900', name: 'A' }, { nit: '1', name: 'sin id' }]);

      const statements = db.runBatch.mock.calls[0][0];
      expect(statements).toHaveLength(3);
      expect(statements[0]).toEqual({ statement: 'DELETE FROM plate_client WHERE organization_id = ? AND plaque = ?', values: ['org-1', 'ABC123'] });
      expect(statements[1].statement).toContain('INSERT OR REPLACE INTO client');
      expect(statements[2].values).toEqual(['org-1', 'ABC123', 'c1']);
    });

    it('relacionar un cliente con la placa no repite relaciones', async () => {
      await store.linkPlate('org-1', 'ABC123', 'c1');
      expect(db.run).toHaveBeenCalledWith(
        'INSERT OR IGNORE INTO plate_client (organization_id, plaque, client_id) VALUES (?, ?, ?)', ['org-1', 'ABC123', 'c1']);
    });
  });

  describe('departamentos', () => {
    it('guarda y lee el catálogo como JSON', async () => {
      const departments = [{ code: '05', name: 'Antioquia', municipalities: [{ id: 'm1', name: 'Medellín' }] }];
      await store.saveLocations('org-1', departments, 10);
      expect(db.run.mock.calls[0][1]).toEqual(['org-1', JSON.stringify(departments), 10]);

      db.query.mockResolvedValue([{ data: JSON.stringify(departments), fetched_at: 10 }]);
      expect(await store.loadLocations('org-1')).toEqual({ departments, fetchedAt: 10 });
    });

    it.each([['sin fila', []], ['JSON dañado', [{ data: '{no', fetched_at: 1 }]], ['no es una lista', [{ data: '{"a":1}', fetched_at: 1 }]]])(
      'datos inválidos (%s) se tratan como que no hay nada guardado', async (_name, rows) => {
        db.query.mockResolvedValue(rows);
        expect(await store.loadLocations('org-1')).toBeNull();
      });
  });
});

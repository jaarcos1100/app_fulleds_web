import { Injectable, inject } from '@angular/core';
import { Sale, Shift } from '../models';
import { StorageService } from '../services/storage.service';
import type { OutboxStore, SavedSales } from './outbox-store';
import { SqliteDatabase } from './sqlite-database.service';

interface DataRow {
  data: string;
}

const UPSERT_SALE = 'INSERT INTO sale (id, data, at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data';
const UPSERT_SHIFT =
  'INSERT INTO shift (client_id, data, opened_at) VALUES (?, ?, ?) ON CONFLICT(client_id) DO UPDATE SET data = excluded.data';
const SAVE_STATE = 'INSERT OR REPLACE INTO app_state (key, data) VALUES (?, ?)';
const OPEN_BY_HOSE = 'openByHose';
/** Marca de que lo que las versiones anteriores dejaron en localStorage ya se pasó a la base. */
const LOCAL_STORAGE_IMPORTED = 'localStorageImported';

const saleValues = (sale: Sale) => [sale.id, JSON.stringify(sale), Number(sale.at) || 0];
const shiftValues = (shift: Shift) => [shift.clientId, JSON.stringify(shift), Number(shift.openedAt) || 0];
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** Lee cada fila por separado: una dañada se salta (y se deja constancia) sin perder las demás. */
function parseRows<T>(rows: DataRow[], what: string): T[] {
  const items: T[] = [];
  for (const row of rows) {
    try {
      const item = JSON.parse(row.data) as T;
      if (isRecord(item)) {
        items.push(item);
      }
    } catch (error) {
      console.warn(`[Outbox] se ignora un registro dañado de ${what}`, error);
    }
  }
  return items;
}

/**
 * Ventas, mangueras abiertas y turnos, guardados en la base SQLite cifrada del teléfono. Cada venta y cada turno es su
 * propia fila: guardar un cambio solo escribe esa fila (no todo el histórico) y una fila dañada no arrastra a las demás.
 *
 * Las escrituras se hacen de una en una y en el orden en que se pidieron, para que un cambio viejo nunca quede encima
 * de uno nuevo de la misma venta.
 */
@Injectable({ providedIn: 'root' })
export class SqliteOutboxStore implements OutboxStore {
  private db = inject(SqliteDatabase);
  private storage = inject(StorageService);
  private writes: Promise<unknown> = Promise.resolve();
  private importing?: Promise<void>;

  async loadSales(): Promise<SavedSales> {
    await this.importLocalStorage();
    const rows = await this.db.query<DataRow>('SELECT data FROM sale ORDER BY at, rowid');
    const [state] = await this.db.query<DataRow>('SELECT data FROM app_state WHERE key = ?', [OPEN_BY_HOSE]);
    let openByHose: Record<number, string> = {};
    try {
      const parsed: unknown = state ? JSON.parse(state.data) : {};
      openByHose = isRecord(parsed) ? (parsed as Record<number, string>) : {};
    } catch (error) {
      console.warn('[Outbox] las mangueras abiertas guardadas están dañadas', error);
    }
    return { sales: parseRows<Sale>(rows, 'ventas'), openByHose };
  }

  async loadShifts(): Promise<Shift[]> {
    await this.importLocalStorage();
    return parseRows<Shift>(await this.db.query<DataRow>('SELECT data FROM shift ORDER BY opened_at, rowid'), 'turnos');
  }

  saveSales(sales: Sale[]): Promise<void> {
    if (sales.length === 0) {
      return Promise.resolve();
    }
    return this.write(() => this.db.runBatch(sales.map(sale => ({ statement: UPSERT_SALE, values: saleValues(sale) }))));
  }

  saveOpenByHose(openByHose: Record<number, string>): Promise<void> {
    return this.write(() => this.db.run(SAVE_STATE, [OPEN_BY_HOSE, JSON.stringify(openByHose)]));
  }

  saveShifts(shifts: Shift[], removedIds: string[]): Promise<void> {
    if (shifts.length === 0 && removedIds.length === 0) {
      return Promise.resolve();
    }
    return this.write(() => this.db.runBatch([
      ...removedIds.map(id => ({ statement: 'DELETE FROM shift WHERE client_id = ?', values: [id] })),
      ...shifts.map(shift => ({ statement: UPSERT_SHIFT, values: shiftValues(shift) }))
    ]));
  }

  /** Pone la escritura en fila detrás de las anteriores. Si una falla, las siguientes se siguen intentando. */
  private write(action: () => Promise<void>): Promise<void> {
    const next = this.writes.then(action);
    this.writes = next.catch(() => undefined);
    return next;
  }

  /**
   * Las versiones anteriores de la app guardaban ventas y turnos en localStorage. La primera vez se pasan a la base (en
   * una sola transacción, sin pisar lo que ya esté en ella) y solo después se borran de localStorage. Si falla, se deja
   * todo como estaba y se reintenta en el siguiente arranque.
   */
  private importLocalStorage(): Promise<void> {
    this.importing ??= this.runImport().catch((error: unknown) => {
      this.importing = undefined;
      throw error;
    });
    return this.importing;
  }

  private async runImport(): Promise<void> {
    const [done] = await this.db.query<DataRow>('SELECT data FROM app_state WHERE key = ?', [LOCAL_STORAGE_IMPORTED]);
    if (done) {
      return;
    }
    const sales = this.storage.get<unknown>('sales', []);
    const shifts = this.storage.get<unknown>('shifts', []);
    const openByHose = this.storage.get<unknown>('openByHose', {});
    const validSales = (Array.isArray(sales) ? sales : []).filter((sale): sale is Sale => isRecord(sale) && typeof sale['id'] === 'string');
    const validShifts = (Array.isArray(shifts) ? shifts : [])
      .filter((shift): shift is Shift => isRecord(shift) && typeof shift['clientId'] === 'string');

    await this.db.runBatch([
      ...validSales.map(sale => ({ statement: 'INSERT OR IGNORE INTO sale (id, data, at) VALUES (?, ?, ?)', values: saleValues(sale) })),
      ...validShifts.map(shift => ({
        statement: 'INSERT OR IGNORE INTO shift (client_id, data, opened_at) VALUES (?, ?, ?)', values: shiftValues(shift)
      })),
      ...(isRecord(openByHose) && Object.keys(openByHose).length > 0
        ? [{ statement: 'INSERT OR IGNORE INTO app_state (key, data) VALUES (?, ?)', values: [OPEN_BY_HOSE, JSON.stringify(openByHose)] }]
        : []),
      { statement: SAVE_STATE, values: [LOCAL_STORAGE_IMPORTED, JSON.stringify(Date.now())] }
    ]);
    this.storage.remove('sales');
    this.storage.remove('shifts');
    this.storage.remove('openByHose');
  }
}

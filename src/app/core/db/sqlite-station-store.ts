import { Injectable, inject } from '@angular/core';
import { Island, StationSnapshot } from '../models';
import type { StationStore } from './station-store';
import { SqliteDatabase } from './sqlite-database.service';

interface StationRow {
  data: string;
  fetched_at: number;
}

/** Islas descargadas, guardadas en la base SQLite cifrada del teléfono. */
@Injectable({ providedIn: 'root' })
export class SqliteStationStore implements StationStore {
  private db = inject(SqliteDatabase);

  async load(organizationId: string): Promise<StationSnapshot | null> {
    const [row] = await this.db.query<StationRow>(
      'SELECT data, fetched_at FROM station WHERE organization_id = ?', [organizationId]);
    if (!row) {
      return null;
    }
    try {
      const islands = JSON.parse(row.data) as Island[];
      return Array.isArray(islands) ? { organizationId, islands, fetchedAt: Number(row.fetched_at) } : null;
    } catch {
      return null; // datos dañados: se tratan como si no hubiera nada guardado y se vuelven a descargar
    }
  }

  async save(snapshot: StationSnapshot): Promise<void> {
    await this.db.run(
      'INSERT OR REPLACE INTO station (organization_id, data, fetched_at) VALUES (?, ?, ?)',
      [snapshot.organizationId, JSON.stringify(snapshot.islands), snapshot.fetchedAt]);
  }
}

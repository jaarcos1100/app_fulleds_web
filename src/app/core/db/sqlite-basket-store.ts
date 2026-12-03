import { Injectable, inject } from '@angular/core';
import { BasketProduct, BasketSnapshot } from '../models';
import type { BasketStore } from './basket-store';
import { SqliteDatabase } from './sqlite-database.service';

interface BasketRow {
  data: string;
  fetched_at: number;
}

/** Catálogo de canastilla descargado, guardado en la base SQLite cifrada del teléfono. */
@Injectable({ providedIn: 'root' })
export class SqliteBasketStore implements BasketStore {
  private db = inject(SqliteDatabase);

  async load(organizationId: string): Promise<BasketSnapshot | null> {
    const [row] = await this.db.query<BasketRow>(
      'SELECT data, fetched_at FROM basket WHERE organization_id = ?', [organizationId]);
    if (!row) {
      return null;
    }
    try {
      const products = JSON.parse(row.data) as BasketProduct[];
      return Array.isArray(products) ? { organizationId, products, fetchedAt: Number(row.fetched_at) } : null;
    } catch {
      return null; // datos dañados: se tratan como si no hubiera nada guardado y se vuelven a descargar
    }
  }

  async save(snapshot: BasketSnapshot): Promise<void> {
    await this.db.run(
      'INSERT OR REPLACE INTO basket (organization_id, data, fetched_at) VALUES (?, ?, ?)',
      [snapshot.organizationId, JSON.stringify(snapshot.products), snapshot.fetchedAt]);
  }
}

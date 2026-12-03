import { Injectable, inject } from '@angular/core';
import { Sale, Shift } from '../models';
import { StorageService } from '../services/storage.service';
import type { OutboxStore, SavedSales } from './outbox-store';

/** Reemplaza los que ya están (en su lugar) y agrega al final los nuevos. */
function upsert<T>(list: T[], items: T[], idOf: (item: T) => string): T[] {
  const result = [...list];
  for (const item of items) {
    const index = result.findIndex(existing => idOf(existing) === idOf(item));
    if (index >= 0) {
      result[index] = item;
    } else {
      result.push(item);
    }
  }
  return result;
}

/**
 * Almacén para el navegador (desarrollo y pruebas): localStorage, SIN cifrar. En el teléfono se usa SqliteOutboxStore.
 * Usa las mismas claves que las versiones anteriores de la app (`sales`, `openByHose`, `shifts`).
 */
@Injectable({ providedIn: 'root' })
export class LocalOutboxStore implements OutboxStore {
  private storage = inject(StorageService);

  async loadSales(): Promise<SavedSales> {
    const openByHose = this.storage.get<Record<number, string>>('openByHose', {});
    return {
      sales: this.list<Sale>('sales'),
      openByHose: openByHose && typeof openByHose === 'object' && !Array.isArray(openByHose) ? openByHose : {}
    };
  }

  async loadShifts(): Promise<Shift[]> {
    return this.list<Shift>('shifts');
  }

  async saveSales(sales: Sale[]): Promise<void> {
    if (sales.length > 0) {
      this.storage.set('sales', upsert(this.list<Sale>('sales'), sales, sale => sale.id));
    }
  }

  async saveOpenByHose(openByHose: Record<number, string>): Promise<void> {
    this.storage.set('openByHose', openByHose);
  }

  async saveShifts(shifts: Shift[], removedIds: string[]): Promise<void> {
    const removed = new Set(removedIds);
    const kept = this.list<Shift>('shifts').filter(shift => !removed.has(shift.clientId));
    this.storage.set('shifts', upsert(kept, shifts, shift => shift.clientId));
  }

  private list<T>(key: string): T[] {
    const stored = this.storage.get<T[]>(key, []);
    return Array.isArray(stored) ? stored : [];
  }
}

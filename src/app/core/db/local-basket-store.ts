import { Injectable, inject } from '@angular/core';
import { BasketSnapshot } from '../models';
import { StorageService } from '../services/storage.service';
import type { BasketStore } from './basket-store';

/** Almacén para el navegador (desarrollo y pruebas): localStorage, SIN cifrar. En el teléfono se usa SqliteBasketStore. */
@Injectable({ providedIn: 'root' })
export class LocalBasketStore implements BasketStore {
  private storage = inject(StorageService);

  async load(organizationId: string): Promise<BasketSnapshot | null> {
    const snapshot = this.all()[organizationId];
    // Datos con otro formato (por ejemplo, de una versión anterior) se ignoran.
    return snapshot && Array.isArray(snapshot.products) && typeof snapshot.fetchedAt === 'number' ? snapshot : null;
  }

  async save(snapshot: BasketSnapshot): Promise<void> {
    this.storage.set('basket', { ...this.all(), [snapshot.organizationId]: snapshot });
  }

  private all(): Record<string, BasketSnapshot> {
    const stored = this.storage.get<Record<string, BasketSnapshot>>('basket', {});
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  }
}

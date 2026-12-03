import { Injectable, inject } from '@angular/core';
import { StationSnapshot } from '../models';
import { StorageService } from '../services/storage.service';
import type { StationStore } from './station-store';

/** Almacén para el navegador (desarrollo y pruebas): localStorage, SIN cifrar. En el teléfono se usa SqliteStationStore. */
@Injectable({ providedIn: 'root' })
export class LocalStationStore implements StationStore {
  private storage = inject(StorageService);

  async load(organizationId: string): Promise<StationSnapshot | null> {
    const snapshot = this.all()[organizationId];
    // Datos con otro formato (por ejemplo, de una versión anterior) se ignoran.
    return snapshot && Array.isArray(snapshot.islands) && typeof snapshot.fetchedAt === 'number' ? snapshot : null;
  }

  async save(snapshot: StationSnapshot): Promise<void> {
    this.storage.set('station', { ...this.all(), [snapshot.organizationId]: snapshot });
  }

  private all(): Record<string, StationSnapshot> {
    const stored = this.storage.get<Record<string, StationSnapshot>>('station', {});
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  }
}

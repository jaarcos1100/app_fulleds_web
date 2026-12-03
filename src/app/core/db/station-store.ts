import { InjectionToken, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { StationSnapshot } from '../models';
import { LocalStationStore } from './local-station-store';
import { SqliteStationStore } from './sqlite-station-store';

/** Dónde se guardan las islas descargadas, para poder trabajar sin conexión. */
export interface StationStore {
  /** Las islas guardadas de esa organización, o null si nunca se descargaron. */
  load(organizationId: string): Promise<StationSnapshot | null>;
  /** Reemplaza lo guardado de esa organización. */
  save(snapshot: StationSnapshot): Promise<void>;
}

/** En el teléfono: SQLite cifrada. En el navegador (solo desarrollo y pruebas): localStorage, SIN cifrar. */
export const STATION_STORE = new InjectionToken<StationStore>('STATION_STORE', {
  providedIn: 'root',
  factory: () => (Capacitor.isNativePlatform() ? inject(SqliteStationStore) : inject(LocalStationStore))
});

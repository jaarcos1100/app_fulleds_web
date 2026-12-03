import { InjectionToken, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { BasketSnapshot } from '../models';
import { LocalBasketStore } from './local-basket-store';
import { SqliteBasketStore } from './sqlite-basket-store';

/** Dónde se guarda el catálogo de canastilla descargado, para poder vender sin conexión. */
export interface BasketStore {
  /** El catálogo guardado de esa organización, o null si nunca se descargó. */
  load(organizationId: string): Promise<BasketSnapshot | null>;
  /** Reemplaza lo guardado de esa organización. */
  save(snapshot: BasketSnapshot): Promise<void>;
}

/** En el teléfono: SQLite cifrada. En el navegador (solo desarrollo y pruebas): localStorage, SIN cifrar. */
export const BASKET_STORE = new InjectionToken<BasketStore>('BASKET_STORE', {
  providedIn: 'root',
  factory: () => (Capacitor.isNativePlatform() ? inject(SqliteBasketStore) : inject(LocalBasketStore))
});

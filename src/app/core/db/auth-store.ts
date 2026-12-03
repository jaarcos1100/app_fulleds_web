import { InjectionToken, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { CachedCredential, Session } from '../models';
import { LocalAuthStore } from './local-auth-store';
import { SqliteAuthStore } from './sqlite-auth-store';

/** Dónde se guardan la sesión y las credenciales para entrar sin conexión. */
export interface AuthStore {
  /** Prepara el almacén (en el teléfono, abre la base cifrada). */
  init(): Promise<void>;
  loadSession(): Promise<Session | null>;
  saveSession(session: Session): Promise<void>;
  clearSession(): Promise<void>;
  getCredential(email: string): Promise<CachedCredential | null>;
  saveCredential(email: string, credential: CachedCredential): Promise<void>;
}

/**
 * En el teléfono: SQLite cifrada. En el navegador (solo desarrollo y pruebas): localStorage, SIN cifrar.
 *
 * PROVISIONAL, junto con el inicio de sesión sin conexión (ver AuthService).
 */
export const AUTH_STORE = new InjectionToken<AuthStore>('AUTH_STORE', {
  providedIn: 'root',
  factory: () => (Capacitor.isNativePlatform() ? inject(SqliteAuthStore) : inject(LocalAuthStore))
});

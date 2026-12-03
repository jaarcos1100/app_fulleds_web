import { Injectable, inject } from '@angular/core';
import { CachedCredential, Session } from '../models';
import { StorageService } from '../services/storage.service';
import type { AuthStore } from './auth-store';

/**
 * Almacén para el navegador (desarrollo y pruebas): localStorage, SIN cifrar. En el teléfono no se usa:
 * ahí se usa SqliteAuthStore.
 */
@Injectable({ providedIn: 'root' })
export class LocalAuthStore implements AuthStore {
  private storage = inject(StorageService);

  async init(): Promise<void> {
    /* nada que preparar */
  }

  async loadSession(): Promise<Session | null> {
    return this.storage.get<Session | null>('session', null);
  }

  async saveSession(session: Session): Promise<void> {
    this.storage.set('session', session);
  }

  async clearSession(): Promise<void> {
    this.storage.remove('session');
  }

  async getCredential(email: string): Promise<CachedCredential | null> {
    const entry = this.all()[email];
    // Formatos antiguos (por ejemplo un texto suelto) se ignoran.
    return entry && typeof entry === 'object' ? entry : null;
  }

  async saveCredential(email: string, credential: CachedCredential): Promise<void> {
    this.storage.set('cachedCreds', { ...this.all(), [email]: credential });
  }

  private all(): Record<string, CachedCredential> {
    const stored = this.storage.get<Record<string, CachedCredential>>('cachedCreds', {});
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  }
}

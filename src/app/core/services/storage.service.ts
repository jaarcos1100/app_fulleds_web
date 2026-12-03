import { Injectable } from '@angular/core';

const PREFIX = 'eds.';

/** Almacenamiento local del dispositivo. Nunca lanza: si no hay acceso devuelve el valor por defecto. */
@Injectable({ providedIn: 'root' })
export class StorageService {
  get<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  set<T>(key: string, value: T): void {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      /* sin espacio o bloqueado: la app sigue funcionando en memoria */
    }
  }

  remove(key: string): void {
    try {
      localStorage.removeItem(PREFIX + key);
    } catch {
      /* ignorar */
    }
  }
}

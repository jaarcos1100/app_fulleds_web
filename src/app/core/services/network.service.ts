import { Injectable, signal } from '@angular/core';
import { Observable, Subject } from 'rxjs';

/**
 * Estado de conectividad del equipo (Wi-Fi / datos), según el sistema. Para probar el modo sin conexión se apaga la red
 * del equipo: ya no se puede forzar desde la barra de estado.
 */
@Injectable({ providedIn: 'root' })
export class NetworkService {
  readonly online = signal(typeof navigator === 'undefined' ? true : navigator.onLine);

  private readonly changeSubject = new Subject<boolean>();
  readonly changes$: Observable<boolean> = this.changeSubject.asObservable();

  constructor() {
    window.addEventListener('online', () => this.set(true));
    window.addEventListener('offline', () => this.set(false));
    // con la app en segundo plano Android puede no entregar esos eventos: al volver se lee el estado actual
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.set(navigator.onLine);
      }
    });
  }

  set(value: boolean): void {
    if (this.online() === value) {
      return;
    }
    this.online.set(value);
    this.changeSubject.next(value);
  }
}

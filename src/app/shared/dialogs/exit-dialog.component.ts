import { Component, inject, signal } from '@angular/core';
import { ModalController, NavController } from '@ionic/angular';
import { AuthService } from '../../core/services/auth.service';
import { HoseReadingsService } from '../../core/services/hose-readings.service';
import { NetworkService } from '../../core/services/network.service';
import { SalesService } from '../../core/services/sales.service';
import { ShiftService } from '../../core/services/shift.service';
import { SyncService } from '../../core/services/sync.service';

/** Cerrar sesión. Para cambiar de isla hay que cerrar sesión y volver a entrar. */
@Component({
  selector: 'app-exit-dialog',
  standalone: false,
  template: `
    <app-dialog-layout title="Cerrar sesión">
      <h1>Cerrar sesión</h1>
      <p class="dialog-text">
        @if (sales.pendingCount() > 0) {
          Hay {{ sales.pendingCount() }} venta(s) sin sincronizar. Se enviarán antes de cerrar el turno.
        } @else {
          Todas las ventas están sincronizadas.
        }
        <br>Para cambiar de isla debes cerrar sesión. Cerrar el turno necesita conexión a internet.
      </p>
      @if (auth.tokenExpired()) {
        <p class="dialog-text">Tu sesión expiró: el turno se cierra aquí y sus ventas se envían cuando vuelvas a iniciar sesión.</p>
      }
      @if (error()) { <p class="dialog-text" role="alert">{{ error() }}</p> }
      <ion-button class="main-button" [disabled]="busy()" (click)="logout()">
        {{ busy() ? 'Enviando…' : 'Cerrar sesión' }}
      </ion-button>
      <ion-button class="outline-button" [disabled]="busy()" (click)="cancel()">Cancelar</ion-button>
    </app-dialog-layout>
  `
})
export class ExitDialogComponent {
  sales = inject(SalesService);
  auth = inject(AuthService);
  private readings = inject(HoseReadingsService);
  private shift = inject(ShiftService);
  private sync = inject(SyncService);
  private nav = inject(NavController);
  private modalController = inject(ModalController);
  private network = inject(NetworkService);

  readonly busy = signal(false);
  readonly error = signal('');

  async logout(): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      // Con el token vencido no se puede enviar nada: el turno se cierra aquí, con sus lecturas finales, y todo (ventas
      // y cierre) sube cuando el islero vuelva a iniciar sesión.
      if (this.auth.tokenExpired()) {
        if (this.shift.current()) {
          const finals = await this.readings.askFinal();
          if (!finals) {
            return;
          }
          this.shift.closeCurrent(finals);
        }
        await this.modalController.dismiss();
        this.auth.logout();
        await this.nav.navigateRoot('/login');
        return;
      }
      // Como en FullSuit: el turno solo se cierra con conexión y con sus ventas ya arriba. Sin turno que cerrar
      // (o con el cierre ya hecho en el equipo y sin enviar) se sigue igual.
      const hasShift = !!this.shift.current();
      const closePending = this.shift.pendingShifts().some(s => !!s.closedAt);
      if ((hasShift || closePending) && !this.network.online()) {
        this.error.set('Para cerrar el turno necesitas conexión a internet: así las ventas quedan en el servidor antes de cerrarlo.');
        return;
      }
      if (hasShift) {
        // primero las ventas, para no pedir las lecturas finales si no se pueden enviar
        await this.sync.syncAndWait();
        if (this.sync.stopReason()) {
          this.error.set(`${this.sync.stopReason()!.message} No se cerró el turno.`);
          return;
        }
        // Cerrar el turno pide la lectura final de cada manguera; si el islero cancela, no se cierra nada.
        const finals = await this.readings.askFinal();
        if (!finals) {
          return;
        }
        this.shift.closeCurrent(finals);
      }
      await this.sync.syncAndWait();
      if (this.sync.stopReason() || this.shift.pendingShifts().some(s => !!s.closedAt)) {
        this.error.set(`${this.sync.stopReason()?.message ?? 'No se pudo enviar el cierre del turno.'} Intenta de nuevo.`);
        return;
      }
      await this.modalController.dismiss();
      this.auth.logout();
      await this.nav.navigateRoot('/login');
    } finally {
      this.busy.set(false);
    }
  }

  cancel(): void {
    void this.modalController.dismiss();
  }
}

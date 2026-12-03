import { Component, computed, inject } from '@angular/core';
import { NetworkService } from '../../core/services/network.service';
import { PendingItem, PendingKind, PendingService } from '../../core/services/pending.service';
import { SyncService } from '../../core/services/sync.service';

interface Group {
  kind: PendingKind;
  title: string;
  items: PendingItem[];
}

const GROUPS: { kind: PendingKind; title: string }[] = [
  { kind: 'shift', title: 'Turnos' },
  { kind: 'client', title: 'Clientes nuevos' },
  { kind: 'sale', title: 'Ventas' }
];

/** Panel de sincronización: lo que está guardado en el equipo y falta por subir, con el motivo de lo que se rechazó. */
@Component({
  selector: 'app-sync-panel-dialog',
  standalone: false,
  styleUrl: './sync-panel-dialog.component.scss',
  template: `
    <app-dialog-layout title="Sincronización">
      <h1>Pendiente por subir</h1>

      <p class="state" [class.offline]="!network.online()">
        <span class="dot"></span>
        {{ network.online() ? 'Hay conexión con el servidor' : 'Sin conexión: se enviará cuando vuelva' }}
      </p>

      @if (sync.stopReason(); as stop) {
        <p class="stop" role="alert">{{ stop.message }}</p>
      }

      @if (groups().length === 0) {
        <p class="empty">Todo está sincronizado.</p>
      }

      @for (group of groups(); track group.kind) {
        <h2>{{ group.title }} <span class="count">{{ group.items.length }}</span></h2>
        @for (item of group.items; track item.id) {
          <div class="item" [class.rejected]="!!item.error">
            <strong>{{ item.title }}</strong>
            <p>{{ item.detail }}</p>
            @if (item.error) { <p class="why">No se pudo enviar: {{ item.error }}</p> }
          </div>
        }
      }

      <ion-button class="main-button" [disabled]="!network.online() || sync.syncing() || pending.count() === 0" (click)="syncNow()">
        @if (sync.syncing()) {
          <ion-spinner name="crescent" aria-hidden="true"></ion-spinner>&nbsp;Sincronizando…
        } @else {
          Sincronizar ahora
        }
      </ion-button>
    </app-dialog-layout>
  `
})
export class SyncPanelDialogComponent {
  network = inject(NetworkService);
  sync = inject(SyncService);
  pending = inject(PendingService);

  readonly groups = computed<Group[]>(() =>
    GROUPS
      .map(group => ({ ...group, items: this.pending.items().filter(item => item.kind === group.kind) }))
      .filter(group => group.items.length > 0));

  syncNow(): void {
    void this.sync.syncAndWait();
  }
}

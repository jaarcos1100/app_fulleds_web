import { Component, inject } from '@angular/core';
import { ModalController } from '@ionic/angular';
import { NetworkService } from '../../core/services/network.service';
import { PendingService } from '../../core/services/pending.service';
import { SyncService } from '../../core/services/sync.service';
import { SyncPanelDialogComponent } from '../dialogs/sync-panel-dialog.component';

/** Indicador de conexión y de lo pendiente por sincronizar (siempre visible). Tocar lo pendiente abre el panel. */
@Component({
  selector: 'app-connection-status',
  standalone: false,
  styleUrl: './connection-status.component.scss',
  template: `
    <div class="statusbar" [class.offline]="!network.online()">
      <!-- solo informa: sigue la conexión real del equipo (no se puede cambiar tocándolo) -->
      <span class="pill status" role="status">
        <span class="dot"></span>{{ network.online() ? 'En línea' : 'Sin conexión' }}
      </span>
      @if (pending.count() > 0) {
        <button type="button" class="pill sync" [class.rejected]="pending.rejectedCount() > 0" (click)="openPanel()">
          @if (sync.syncing()) { ⟳ Sincronizando… } @else { ⟳ {{ pending.count() }} pendiente{{ pending.count() === 1 ? '' : 's' }} }
        </button>
      }
    </div>
  `
})
export class ConnectionStatusComponent {
  network = inject(NetworkService);
  pending = inject(PendingService);
  sync = inject(SyncService);
  private modalController = inject(ModalController);

  async openPanel(): Promise<void> {
    const modal = await this.modalController.create({ component: SyncPanelDialogComponent, cssClass: 'fullscreen' });
    await modal.present();
  }
}

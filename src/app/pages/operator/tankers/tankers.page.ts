import { Component, inject } from '@angular/core';
import { ModalController, NavController } from '@ionic/angular';
import { FuelKey, Hose } from '../../../core/models';
import { AuthService } from '../../../core/services/auth.service';
import { CatalogService } from '../../../core/services/catalog.service';
import { SalesService } from '../../../core/services/sales.service';
import { StationService } from '../../../core/services/station.service';
import { AuthorizeSaleDialogComponent } from '../dialogs/authorize-sale-dialog.component';

@Component({
  selector: 'app-tankers',
  standalone: false,
  templateUrl: './tankers.page.html',
  styleUrl: './tankers.page.scss'
})
export class TankersPage {
  auth = inject(AuthService);
  catalog = inject(CatalogService);
  sales = inject(SalesService);
  private station = inject(StationService);
  private modalController = inject(ModalController);
  private nav = inject(NavController);

  readonly fuels: { key: FuelKey; label: string }[] = [
    { key: 'gasolina', label: 'Gasolina' },
    { key: 'diesel', label: 'Diesel' },
    { key: 'urea', label: 'Urea' }
  ];

  private busy = false;

  /** Al entrar (y al volver de terminar una venta) se toma lo que el administrador haya cambiado en la isla. */
  ionViewWillEnter(): void {
    void this.station.refreshSelected();
  }

  async openHose(hose: Hose): Promise<void> {
    if (this.busy) {
      return;
    }
    this.busy = true;
    try {
      const openSaleId = this.sales.openByHose()[hose.id];
      if (openSaleId) {
        this.sales.currentSaleId.set(openSaleId);
        await this.nav.navigateForward('/operator/info-sale');
        return;
      }
      const modal = await this.modalController.create({
        component: AuthorizeSaleDialogComponent,
        componentProps: { hose },
        cssClass: 'fullscreen'
      });
      await modal.present();
      const { role } = await modal.onDidDismiss();
      if (role === 'authorized') {
        await this.nav.navigateForward('/operator/info-sale');
      }
    } finally {
      this.busy = false;
    }
  }
}

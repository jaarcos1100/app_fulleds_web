import { Component, inject } from '@angular/core';
import { ModalController, NavController } from '@ionic/angular';
import { CatalogService } from '../../../core/services/catalog.service';
import { SalesService } from '../../../core/services/sales.service';
import { PlateDialogComponent } from '../dialogs/plate-dialog.component';

@Component({
  selector: 'app-info-sale',
  standalone: false,
  templateUrl: './info-sale.page.html',
  styleUrl: './info-sale.page.scss'
})
export class InfoSalePage {
  sales = inject(SalesService);
  catalog = inject(CatalogService);
  private modalController = inject(ModalController);
  private nav = inject(NavController);


  /** Si se llega sin una venta en curso (recarga de la app, enlace directo) se vuelve a Tanqueos. */
  ionViewWillEnter(): void {
    if (!this.sales.current()) {
      void this.nav.navigateRoot('/operator/tankers');
    }
  }

  async changePlaque(): Promise<void> {
    const sale = this.sales.current();
    if (!sale) {
      return;
    }
    const modal = await this.modalController.create({
      component: PlateDialogComponent,
      componentProps: { title: 'Cambiar placa', value: sale.plaque },
      cssClass: 'fullscreen'
    });
    await modal.present();
    const { data, role } = await modal.onDidDismiss<string>();
    if (role === 'saved' && data) {
      this.sales.changePlaque(sale.id, data);
    }
  }

  next(): void {
    void this.nav.navigateForward('/operator/invoice');
  }
}

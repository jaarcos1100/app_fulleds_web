import { Component, computed, inject } from '@angular/core';
import { ModalController, NavController } from '@ionic/angular';
import { BasketProduct } from '../../../core/models';
import { BasketService } from '../../../core/services/basket.service';
import { BasketCatalogService } from '../../../core/services/basket-catalog.service';
import { SalesService } from '../../../core/services/sales.service';
import { ToastService } from '../../../core/services/toast.service';
import { PlateDialogComponent } from '../dialogs/plate-dialog.component';
import { QuantityDialogComponent } from '../dialogs/quantity-dialog.component';

@Component({
  selector: 'app-basket',
  standalone: false,
  templateUrl: './basket.page.html',
  styleUrl: './basket.page.scss'
})
export class BasketPage {
  basket = inject(BasketService);
  readonly catalog = inject(BasketCatalogService);
  private sales = inject(SalesService);
  private toast = inject(ToastService);
  private modalController = inject(ModalController);
  private nav = inject(NavController);

  readonly products = computed(() => {
    const q = this.basket.filter().trim().toLowerCase();
    return this.catalog.products().filter(p => !q || p.name.toLowerCase().includes(q));
  });

  /** Al entrar se toma la canastilla del servidor (precios y stock actuales); sin conexión, la última guardada. */
  ionViewWillEnter(): void {
    void this.catalog.load();
  }

  priceWithTax(product: BasketProduct): number {
    return product.price * (1 + product.tax);
  }

  async addProduct(product: BasketProduct): Promise<void> {
    if (product.available === false) {
      void this.toast.presentToastError(`${product.name} está agotado`);
      return;
    }
    const modal = await this.modalController.create({
      component: QuantityDialogComponent,
      componentProps: { product },
      cssClass: 'fullscreen'
    });
    await modal.present();
    const { data, role } = await modal.onDidDismiss<number>();
    if (role === 'saved' && data) {
      this.basket.add(product, data);
    }
  }

  async next(): Promise<void> {
    if (this.basket.lines().length === 0) {
      void this.toast.presentToastError('Agrega al menos un producto');
      return;
    }
    const modal = await this.modalController.create({
      component: PlateDialogComponent,
      componentProps: { title: 'Regresar' },
      cssClass: 'fullscreen'
    });
    await modal.present();
    const { data, role } = await modal.onDidDismiss<string>();
    if (role === 'saved' && data) {
      this.sales.createBasketSale(this.basket.lines(), data, this.basket.total());
      this.basket.clear();
      await this.nav.navigateForward('/operator/invoice');
    }
  }
}

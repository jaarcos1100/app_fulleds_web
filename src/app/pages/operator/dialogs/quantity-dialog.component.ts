import { Component, Input, signal, inject } from '@angular/core';
import { FormControl } from '@angular/forms';
import { ModalController } from '@ionic/angular';
import { BasketProduct } from '../../../core/models';

/** Cantidad de un producto de la canastilla. Devuelve el número de unidades. */
@Component({
  selector: 'app-quantity-dialog',
  standalone: false,
  template: `
    <app-dialog-layout title="Cantidad">
      <h1>{{ product.name }}</h1>
      <p class="dialog-text">{{ product.price * (1 + product.tax) | cop }}</p>
      <div class="field">
        <input type="number" inputmode="numeric" min="1" placeholder="Cantidad" [formControl]="quantity" (input)="error.set('')">
      </div>
      @if (error()) { <div class="field-err">{{ error() }}</div> }
      <ion-button class="main-button" (click)="accept()">Agregar</ion-button>
    </app-dialog-layout>
  `
})
export class QuantityDialogComponent {
  private modalController = inject(ModalController);

  @Input() product!: BasketProduct;

  readonly quantity = new FormControl<number | null>(1);
  readonly error = signal('');

  accept(): void {
    const qty = Math.floor(Number(this.quantity.value));
    if (!(qty >= 1 && qty <= 999)) {
      this.error.set('Cantidad inválida (1 a 999)');
      return;
    }
    void this.modalController.dismiss(qty, 'saved');
  }
}

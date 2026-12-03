import { Component, inject } from '@angular/core';
import { ModalController } from '@ionic/angular';

@Component({
  selector: 'app-help-dialog',
  standalone: false,
  template: `
    <app-dialog-layout title="Ayuda">
      <h1>Ayuda</h1>
      <p class="dialog-text">
        Modo sin conexión: puedes registrar ventas aunque no haya internet.
        Se sincronizan automáticamente al recuperar la conexión.
      </p>
      <ion-button class="main-button" (click)="close()">Entendido</ion-button>
    </app-dialog-layout>
  `
})
export class HelpDialogComponent {
  private modalController = inject(ModalController);


  close(): void {
    void this.modalController.dismiss();
  }
}

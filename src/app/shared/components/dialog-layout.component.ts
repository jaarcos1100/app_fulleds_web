import { Component, Input, inject } from '@angular/core';
import { ModalController } from '@ionic/angular';

/** Estructura común de los diálogos a pantalla completa: barra con "← título" y contenido centrado. */
@Component({
  selector: 'app-dialog-layout',
  standalone: false,
  // Ionic necesita que el contenedor del modal sea una página (flex, alto completo).
  host: { class: 'ion-page' },
  styleUrl: './dialog-layout.component.scss',
  template: `
    <ion-header>
      <ion-toolbar class="dialog-toolbar">
        <ion-buttons slot="start" (click)="close()">
          <ion-icon name="arrow-back-outline" class="icon-back"></ion-icon>
        </ion-buttons>
        <ion-title (click)="close()">{{ title }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="dialog-content">
      <div class="dialog-inner"><ng-content></ng-content></div>
    </ion-content>
  `
})
export class DialogLayoutComponent {
  private modalController = inject(ModalController);

  @Input() title = '';

  close(): void {
    void this.modalController.dismiss(null, 'cancel');
  }
}

import { Component, Input, OnInit, inject, signal } from '@angular/core';
import { ModalController } from '@ionic/angular';
import { parseReading } from '../../core/utils/hose-readings';

/** Registrar el volumen (la lectura del contador, en galones) de una manguera. Devuelve el número con el rol `confirm`. */
@Component({
  selector: 'app-hose-volume-dialog',
  standalone: false,
  template: `
    <app-dialog-layout title="Regresar">
      <h1>Registrar volumen de manguera</h1>
      <p class="dialog-text">{{ label }}</p>
      <div class="field">
        <input id="hose-volume" type="text" inputmode="decimal" placeholder="Volumen" [class.invalid]="!!error()"
               [value]="text()" (input)="onInput($any($event.target).value)" (focus)="$any($event.target).select()">
      </div>
      @if (error()) { <div class="field-err">{{ error() }}</div> }
      <ion-button class="main-button" (click)="confirm()">Continuar</ion-button>
    </app-dialog-layout>
  `
})
export class HoseVolumeDialogComponent implements OnInit {
  private modalController = inject(ModalController);

  /** Qué manguera es (surtidor, lado, producto y número). */
  @Input() label = '';
  /** Lo que hay registrado ahora. */
  @Input() value = 0;

  readonly text = signal('');
  readonly error = signal('');

  ngOnInit(): void {
    this.text.set(String(this.value));
  }

  onInput(text: string): void {
    this.text.set(text);
    this.error.set('');
  }

  confirm(): void {
    const volume = parseReading(this.text());
    if (volume === null) {
      this.error.set(this.text().trim() ? 'Ingresa un valor numérico válido' : 'Este campo es obligatorio');
      return;
    }
    void this.modalController.dismiss(volume, 'confirm');
  }
}

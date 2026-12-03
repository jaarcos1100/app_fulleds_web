import { Component, Input, OnInit, signal, inject } from '@angular/core';
import { FormControl } from '@angular/forms';
import { ModalController } from '@ionic/angular';

/** Pide (o corrige) la placa del vehículo. Devuelve la placa en mayúsculas. */
@Component({
  selector: 'app-plate-dialog',
  standalone: false,
  template: `
    <app-dialog-layout [title]="title">
      <h1>Ingresa la placa del vehículo</h1>
      <div class="field">
        <input placeholder="Placa" maxlength="6" [formControl]="plate" (input)="onInput()" class="uppercase"
               [class.invalid]="!!error()">
      </div>
      @if (error()) { <div class="field-err">{{ error() }}</div> }
      <ion-button class="main-button" (click)="accept()">Continuar</ion-button>
    </app-dialog-layout>
  `
})
export class PlateDialogComponent implements OnInit {
  private modalController = inject(ModalController);

  @Input() title = 'Regresar';
  @Input() value = '';

  readonly plate = new FormControl('', { nonNullable: true });
  readonly error = signal('');

  ngOnInit(): void {
    this.plate.setValue(this.value.toUpperCase());
  }

  onInput(): void {
    this.plate.setValue(this.plate.value.toUpperCase(), { emitEvent: false });
    this.error.set('');
  }

  accept(): void {
    const plate = this.plate.value.trim().toUpperCase();
    if (plate.length !== 6) {
      this.error.set(plate ? 'La placa debe tener 6 dígitos' : 'Este campo es obligatorio');
      return;
    }
    void this.modalController.dismiss(plate, 'saved');
  }
}

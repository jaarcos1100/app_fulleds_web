import { Component, Input, signal, inject } from '@angular/core';
import { FormControl } from '@angular/forms';
import { ModalController } from '@ionic/angular';
import { AuthorizeMode, Client, Hose } from '../../../core/models';
import { ClientService } from '../../../core/services/client.service';
import { SalesService } from '../../../core/services/sales.service';

const MAX_MONEY = 9999999;
const MAX_VOLUME = 999;

/** Montos que se tocan de una vez, como en FullEDS Lite. */
export const QUICK_AMOUNTS = [10000, 30000, 60000, 100000, 150000, 200000];

/**
 * Carga: placa y cantidad para autorizar la venta en una manguera. Como en FullEDS Lite no hay conexión con el
 * surtidor, el islero escribe el dinero o el volumen (o toca un monto) y el otro valor se calcula con el precio.
 * Lo que escribió el islero es lo que se envía al servidor: si fue dinero, el valor; si fue volumen, el volumen.
 */
@Component({
  selector: 'app-authorize-sale-dialog',
  standalone: false,
  templateUrl: './authorize-sale-dialog.component.html',
  styleUrl: './authorize-sale-dialog.component.scss'
})
export class AuthorizeSaleDialogComponent {
  private clients = inject(ClientService);
  private sales = inject(SalesService);
  private modalController = inject(ModalController);

  @Input() hose!: Hose;

  readonly document = new FormControl('', { nonNullable: true });
  /** Clientes que coinciden con el documento o nombre escrito. */
  readonly suggestions = signal<Client[]>([]);
  private searchId = 0;
  readonly plate = new FormControl('', { nonNullable: true });
  readonly money = new FormControl<number | null>(null);
  readonly volume = new FormControl<number | null>(null);
  readonly quickAmounts = QUICK_AMOUNTS;

  /** Qué escribió el islero (dinero o volumen): es lo que se envía y lo otro se calcula. */
  readonly mode = signal<Exclude<AuthorizeMode, '0'> | ''>('');
  readonly plateError = signal('');
  readonly valueError = signal('');

  async onDocumentInput(): Promise<void> {
    const id = ++this.searchId;
    const found = await this.clients.search(this.document.value);
    if (id === this.searchId) {
      this.suggestions.set(found);
    }
  }

  onPlateInput(): void {
    this.plate.setValue(this.plate.value.toUpperCase(), { emitEvent: false });
    this.plateError.set('');
  }

  /** Escribió dinero: el volumen es dinero ÷ precio (3 decimales). */
  onMoneyInput(): void {
    this.mode.set('1');
    this.valueError.set('');
    const money = Number(this.money.value);
    this.volume.setValue(money > 0 ? Math.round((money / this.hose.price) * 1000) / 1000 : null, { emitEvent: false });
  }

  /** Escribió volumen: el dinero es volumen × precio, al peso. */
  onVolumeInput(): void {
    this.mode.set('2');
    this.valueError.set('');
    const volume = Number(this.volume.value);
    this.money.setValue(volume > 0 ? Math.round(volume * this.hose.price) : null, { emitEvent: false });
  }

  /** Un monto rápido cuenta como dinero escrito. */
  setQuickAmount(amount: number): void {
    this.money.setValue(amount);
    this.onMoneyInput();
  }

  async authorize(): Promise<void> {
    const plate = this.plate.value.trim().toUpperCase();
    const mode = this.mode();
    const money = Number(this.money.value ?? 0);
    const volume = Number(this.volume.value ?? 0);
    let valid = true;

    if (plate.length !== 6) {
      this.plateError.set(plate ? 'La placa debe tener 6 dígitos' : 'Este campo es obligatorio');
      valid = false;
    }
    if (mode === '') {
      this.valueError.set('Debes ingresar la cantidad de dinero o de volumen');
      valid = false;
    } else if (mode === '1' && !(money >= 1 && money <= MAX_MONEY)) {
      this.valueError.set('Debe ser superior a 0 e inferior a $10.000.000 pesos');
      valid = false;
    } else if (mode === '2' && !(volume > 0 && volume <= MAX_VOLUME)) {
      this.valueError.set('Debe ser superior a 0 e inferior a 1000 galones');
      valid = false;
    } else if (mode === '1' && !(volume > 0 && volume <= MAX_VOLUME)) {
      this.valueError.set('Ese dinero equivale a más de 999 galones');
      valid = false;
    }
    if (!valid || mode === '') {
      return;
    }

    // Se consulta de una vez a qué clientes pertenece la placa: cuando se llegue a elegir el cliente ya está guardado.
    void this.clients.clientsForPlate(plate);
    const sale = this.sales.authorizeFuel(this.hose, plate, mode, mode === '1' ? money : volume);
    await this.modalController.dismiss(sale.id, 'authorized');
  }
}

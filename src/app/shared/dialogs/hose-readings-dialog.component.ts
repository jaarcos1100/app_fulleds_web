import { Component, Input, OnInit, inject, signal } from '@angular/core';
import { ModalController } from '@ionic/angular';
import { FuelKey } from '../../core/models';
import { CatalogService } from '../../core/services/catalog.service';
import { MAX_SHIFT_GALLONS, parseReading } from '../../core/utils/hose-readings';
import { HoseVolumeDialogComponent } from './hose-volume-dialog.component';

/** Una manguera para la que se pide la lectura del contador, con el lugar donde está. */
export interface HoseReadingRow {
  hoseId: number;
  hoseKey?: string;
  /** Nombre completo para los mensajes (surtidor, lado, producto y número). */
  label: string;
  pumpId: number;
  pumpName: string;
  /** 0 = lado 1, 1 = lado 2. */
  side: number;
  product: string;
  fuel: FuelKey;
  /** Al cerrar: la lectura con la que se abrió el turno (la final no puede ser menor). */
  previous?: number;
}

/** Lo que el islero registró para una manguera. */
export interface HoseReadingAnswer {
  hoseId: number;
  hoseKey?: string;
  value: number;
}

/** Un surtidor con sus dos lados, como se muestra en pantalla. */
interface PumpGroup {
  id: number;
  name: string;
  sides: HoseReadingRow[][];
}

/**
 * Lecturas de los contadores de las mangueras, con el mismo aspecto que el resumen de FullEDS Lite: las mangueras en
 * tarjetas por surtidor y lado, y al tocar una se registra su volumen. FullEDS Lite no está conectado al surtidor, así
 * que el islero registra lo que marca cada manguera al abrir el turno y al cerrarlo, partiendo de 0 en todas. Como
 * en Lite, no se compara con lo vendido ni con el turno anterior: solo se exige que todas tengan valor y, al cerrar, que
 * la final no sea menor que la inicial ni la supere en más de 20.000 galones (lo mismo que valida el servidor).
 */
@Component({
  selector: 'app-hose-readings-dialog',
  standalone: false,
  templateUrl: './hose-readings-dialog.component.html',
  styleUrl: './hose-readings-dialog.component.scss'
})
export class HoseReadingsDialogComponent implements OnInit {
  private modalController = inject(ModalController);
  readonly catalog = inject(CatalogService);

  @Input() mode: 'open' | 'close' = 'open';
  @Input() rows: HoseReadingRow[] = [];

  readonly fuels: { key: FuelKey; label: string }[] = [
    { key: 'gasolina', label: 'Gasolina' },
    { key: 'diesel', label: 'Diesel' },
    { key: 'urea', label: 'Urea' }
  ];

  pumps: PumpGroup[] = [];
  /** Lo que hay registrado en cada manguera (id de la manguera → texto). */
  readonly values = signal<Record<number, string>>({});
  readonly error = signal('');

  ngOnInit(): void {
    // Todas parten en 0, como en FullEDS Lite: el islero lee el contador de cada manguera y lo registra. Si se le
    // escribiera de antemano lo esperado, bastaría con pulsar Continuar y no habría control.
    this.pumps = this.groupByPump();
  }

  private groupByPump(): PumpGroup[] {
    const pumps: PumpGroup[] = [];
    for (const row of this.rows) {
      let pump = pumps.find(p => p.id === row.pumpId);
      if (!pump) {
        pump = { id: row.pumpId, name: row.pumpName, sides: [[], []] };
        pumps.push(pump);
      }
      pump.sides[row.side === 1 ? 1 : 0].push(row);
    }
    return pumps;
  }

  setValue(row: HoseReadingRow, text: string): void {
    this.values.update(values => ({ ...values, [row.hoseId]: text }));
    this.error.set('');
  }

  /** Lo que hay registrado en la manguera (0 mientras no se haya registrado nada). */
  shownValue(row: HoseReadingRow): string {
    const typed = this.typed(row);
    return typed === null ? '0' : String(typed);
  }

  private typed(row: HoseReadingRow): number | null {
    return parseReading(this.values()[row.hoseId] ?? '');
  }

  /** Tocar una manguera abre el cuadro para registrar su volumen. */
  async edit(row: HoseReadingRow): Promise<void> {
    const modal = await this.modalController.create({
      component: HoseVolumeDialogComponent,
      cssClass: 'fullscreen',
      componentProps: { label: row.label, value: this.typed(row) ?? 0 }
    });
    await modal.present();
    const { role, data } = await modal.onDidDismiss<number>();
    if (role === 'confirm' && data !== undefined) {
      this.setValue(row, String(data));
    }
  }

  confirm(): void {
    const answers: HoseReadingAnswer[] = [];
    for (const row of this.rows) {
      const value = this.typed(row);
      if (value === null || value <= 0) {
        this.error.set('Debes diligenciar el volumen de todas las mangueras.');
        return;
      }
      if (this.mode === 'close' && row.previous !== undefined) {
        if (value < row.previous) {
          this.error.set(`${row.label}: la lectura final no puede ser menor que la inicial (${row.previous}).`);
          return;
        }
        if (value - row.previous > MAX_SHIFT_GALLONS) {
          this.error.set(`${row.label}: la diferencia con la lectura inicial supera ${MAX_SHIFT_GALLONS} galones. Revisa el número.`);
          return;
        }
      }
      answers.push({ hoseId: row.hoseId, ...(row.hoseKey ? { hoseKey: row.hoseKey } : {}), value });
    }
    void this.modalController.dismiss(answers, 'confirm');
  }
}

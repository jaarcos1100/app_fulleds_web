import { Injectable, inject } from '@angular/core';
import { ModalController } from '@ionic/angular';
import {
  HoseReadingAnswer, HoseReadingRow, HoseReadingsDialogComponent
} from '../../shared/dialogs/hose-readings-dialog.component';
import { HoseReading, Island } from '../models';
import { IslandHose, islandHoses } from '../utils/hose-readings';
import { AuthService } from './auth.service';
import { ShiftService } from './shift.service';

const rowOf = (hose: IslandHose): HoseReadingRow => ({
  hoseId: hose.id,
  ...(hose.key ? { hoseKey: hose.key } : {}),
  label: hose.label,
  pumpId: hose.pumpId,
  pumpName: hose.pumpName,
  side: hose.side,
  product: hose.product,
  fuel: hose.fuel
});

/**
 * Pide al islero la lectura del contador de cada manguera al abrir y al cerrar el turno. FullEDS Lite no está
 * conectado al surtidor: el control de lo despachado es esta lectura, que el servidor usa para calcular lo vendido.
 */
@Injectable({ providedIn: 'root' })
export class HoseReadingsService {
  private modalController = inject(ModalController);
  private shift = inject(ShiftService);
  private auth = inject(AuthService);

  /**
   * Lecturas iniciales de las mangueras de la isla. Devuelve `undefined` si el islero cancela. Devuelve `[]` si no hay
   * nada que pedir: la isla no tiene mangueras o ya hay un turno abierto en ella (se retoma el que quedó en el equipo).
   */
  async askInitial(island: Island): Promise<HoseReading[] | undefined> {
    const hoses = islandHoses(island);
    if (hoses.length === 0 || this.shift.openFor(island)) {
      return [];
    }
    const answers = await this.ask('open', hoses.map(rowOf));
    return answers?.map(answer => ({
      hoseId: answer.hoseId,
      ...(answer.hoseKey ? { hoseKey: answer.hoseKey } : {}),
      initial: answer.value
    }));
  }

  /**
   * Lecturas finales del turno actual (id de la manguera → galones), con la inicial para validar que no sea menor. Devuelve
   * `undefined` si el islero cancela y `{}` si no hay nada que pedir (un turno abierto sin lecturas iniciales).
   */
  async askFinal(): Promise<Record<number, number> | undefined> {
    const shift = this.shift.current();
    if (!shift?.readings?.length) {
      return {};
    }
    const island = this.auth.island();
    const hoses = new Map((island ? islandHoses(island) : []).map(hose => [hose.id, hose]));
    const rows: HoseReadingRow[] = shift.readings.map(reading => {
      const hose = hoses.get(reading.hoseId);
      return {
        // si la isla guardada ya no tiene la manguera, se muestra solo con su número
        ...(hose ? rowOf(hose) : {
          hoseId: reading.hoseId,
          label: `Manguera ${reading.hoseId}`,
          pumpId: 0,
          pumpName: 'Surtidor',
          side: 0,
          product: 'Manguera',
          fuel: 'diesel' as const
        }),
        ...(reading.hoseKey ? { hoseKey: reading.hoseKey } : {}),
        previous: reading.initial
      };
    });
    const answers = await this.ask('close', rows);
    if (!answers) {
      return undefined;
    }
    const finals: Record<number, number> = {};
    for (const answer of answers) {
      finals[answer.hoseId] = answer.value;
    }
    return finals;
  }

  private async ask(mode: 'open' | 'close', rows: HoseReadingRow[]): Promise<HoseReadingAnswer[] | undefined> {
    const modal = await this.modalController.create({
      component: HoseReadingsDialogComponent,
      cssClass: 'fullscreen',
      componentProps: { mode, rows }
    });
    await modal.present();
    const { role, data } = await modal.onDidDismiss<HoseReadingAnswer[]>();
    return role === 'confirm' && data ? data : undefined;
  }
}

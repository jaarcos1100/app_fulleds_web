import { Component, inject, signal } from '@angular/core';
import { NavController } from '@ionic/angular';
import { isShiftConflict, toApiError } from '../../../core/api/api-error';
import { AuthService } from '../../../core/services/auth.service';
import { HoseReadingsService } from '../../../core/services/hose-readings.service';
import { NetworkService } from '../../../core/services/network.service';
import { RestrictionService } from '../../../core/services/restriction.service';
import { OPEN_NEEDS_CONNECTION, ShiftService } from '../../../core/services/shift.service';
import { StationService } from '../../../core/services/station.service';
import { SyncService } from '../../../core/services/sync.service';
import { ToastService } from '../../../core/services/toast.service';
import { Island } from '../../../core/models';
import { formatServerSince } from '../../../core/utils/dates';

@Component({
  selector: 'app-choose-island',
  standalone: false,
  templateUrl: './choose-island.page.html',
  styleUrl: './choose-island.page.scss'
})
export class ChooseIslandPage {
  readonly station = inject(StationService);
  readonly network = inject(NetworkService);
  private auth = inject(AuthService);
  private readings = inject(HoseReadingsService);
  private shift = inject(ShiftService);
  private sync = inject(SyncService);
  private restrictions = inject(RestrictionService);
  private toast = inject(ToastService);
  private nav = inject(NavController);

  /** Se está abriendo el turno de la isla elegida. */
  readonly opening = signal(false);
  /** Motivo por el que no se pudo abrir el turno (por ejemplo, la isla está ocupada). */
  readonly openError = signal('');
  /** Qué se está haciendo mientras se abre el turno (se muestra en lugar de la lista); vacío mientras se digitan las lecturas. */
  readonly openingMessage = signal('');

  /** Cada vez que se entra a la pantalla se intentan actualizar las islas (con conexión) o se muestran las guardadas. */
  ionViewWillEnter(): void {
    this.openError.set('');
    void this.station.load();
  }

  reload(): void {
    this.openError.set('');
    void this.station.load();
  }

  /** Desde cuándo está ocupada: "las 8:30 a. m." si fue hoy, "el 12/11 a las 9:36 a. m." si fue otro día. */
  since(island: Island): string {
    return formatServerSince(island.occupied?.since);
  }

  /** Una isla con turno de otra persona no se puede elegir (la propia sí: es retomar el turno que quedó en este equipo). */
  blocked(island: Island): boolean {
    return !!island.occupied && this.shift.current()?.islandId !== island.id;
  }

  /** Elegir la isla abre el turno. */
  async select(island: Island): Promise<void> {
    if (this.opening() || this.blocked(island)) {
      return;
    }
    this.opening.set(true);
    this.openError.set('');
    try {
      // un turno nuevo necesita conexión: se avisa antes de pedir las lecturas, para que no las digite en vano
      if (this.shift.needsConnection(island)) {
        this.openError.set(OPEN_NEEDS_CONNECTION);
        return;
      }
      // un turno cerrado sin conexión sigue abierto en el servidor hasta que se envía: se envía antes de abrir el nuevo
      if (this.network.online()) {
        this.openingMessage.set('Enviando lo pendiente…');
        await this.sync.syncAndWait();
        this.openingMessage.set('');
      }
      // antes de empezar se pide la lectura de cada manguera; si el islero cancela, el turno no se abre
      const readings = await this.readings.askInitial(island);
      if (!readings) {
        return;
      }
      this.openingMessage.set(`Abriendo el turno de ${island.name}…`);
      const registered = readings.length > 0 ? await this.shift.open(island, readings) : await this.shift.open(island);
      this.auth.selectIsland(island);
      // con el turno abierto se dejan al día las restricciones del equipo, por si se vende sin conexión
      const organizationId = this.auth.session()?.organizationId;
      if (organizationId) {
        void this.restrictions.sync(organizationId, true);
      }
      if (!registered) {
        void this.toast.presentToastWarning('Turno abierto sin conexión. Se registrará cuando haya conexión.');
      }
      await this.nav.navigateRoot('/operator');
    } catch (error) {
      const apiError = toApiError(error, 'No fue posible abrir el turno.');
      this.openError.set(apiError.message);
      if (isShiftConflict(apiError)) {
        void this.station.load(); // para que la isla aparezca como ocupada
      }
    } finally {
      this.opening.set(false);
      this.openingMessage.set('');
    }
  }
}

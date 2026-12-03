import { Injectable, inject, signal } from '@angular/core';
import { toApiError } from '../api/api-error';
import { StationApiService } from '../api/station-api.service';
import { mapIslands } from '../api/station-mapper';
import { STATION_STORE } from '../db/station-store';
import { Island, StationSnapshot } from '../models';
import { AuthService } from './auth.service';
import { NetworkService } from './network.service';

/** "Sin conexión." → "Sin conexión" (para poder armar frases). */
const withoutFinalDot = (text: string) => text.replace(/\.$/, '');

const formatDate = (milliseconds: number) =>
  new Date(milliseconds).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });

/**
 * Islas de la estación de la organización del usuario. Con conexión se descargan del backend y se guardan en el
 * dispositivo; sin conexión (o si el servidor falla) se muestran las últimas guardadas.
 */
@Injectable({ providedIn: 'root' })
export class StationService {
  private api = inject(StationApiService);
  private store = inject(STATION_STORE);
  private auth = inject(AuthService);
  private network = inject(NetworkService);

  readonly islands = signal<Island[]>([]);
  readonly loading = signal(false);
  /** Hay un problema y no hay islas que mostrar. Mensaje listo para el usuario. */
  readonly error = signal('');
  /** Aviso que no impide trabajar (por ejemplo: se muestran las islas guardadas). */
  readonly notice = signal('');

  /** Carga las islas. Nunca lanza: el resultado queda en las señales. Si ya hay una carga en curso, no hace nada. */
  async load(): Promise<void> {
    if (this.loading()) {
      return;
    }
    this.loading.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      const organizationId = this.auth.session()?.organizationId;
      if (!organizationId) {
        this.islands.set([]);
        this.error.set('Tu sesión no tiene una organización asignada. Cierra sesión e inicia de nuevo.');
        return;
      }

      let reason: string;
      if (this.network.online()) {
        try {
          await this.loadFromServer(organizationId);
          return;
        } catch (error) {
          const apiError = toApiError(error, 'No fue posible cargar las islas.');
          reason = apiError.code === 'NETWORK' ? 'No se pudo conectar con el servidor' : withoutFinalDot(apiError.message);
        }
      } else {
        reason = 'Sin conexión';
      }
      await this.loadFromDevice(organizationId, reason);
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * Actualiza la isla en la que se está trabajando con lo que hay ahora en el backend (precios, nombres, mangueras
   * que el administrador cambió). La isla elegida se guarda en el equipo al elegirla, así que sin esto seguiría
   * mostrando los datos de ese momento. Sin conexión o si falla, se deja como está. Nunca lanza.
   */
  async refreshSelected(): Promise<void> {
    const current = this.auth.island();
    const organizationId = this.auth.session()?.organizationId;
    if (!current || !organizationId || !this.network.online()) {
      return;
    }
    try {
      const { islands } = await this.download(organizationId);
      const fresh = islands.find(i => current.key ? i.key === current.key : i.id === current.id);
      if (fresh) {
        const { occupied: _occupied, ...island } = fresh;
        this.auth.selectIsland(island);
      }
    } catch (error) {
      console.warn('[Station] no se pudo actualizar la isla actual', error);
    }
  }

  /** Descarga las islas y las guarda en el equipo. */
  private async download(organizationId: string) {
    const raw = await this.api.list(organizationId);
    const islands = mapIslands(raw.isles);
    // quién ocupa cada isla cambia a cada rato: solo vale en el momento de la descarga, así que no se guarda
    const snapshot: StationSnapshot = {
      organizationId,
      islands: islands.map(({ occupied: _occupied, ...island }) => island),
      fetchedAt: Date.now()
    };
    try {
      await this.store.save(snapshot);
    } catch (error) {
      console.warn('[Station] no se pudieron guardar las islas en el dispositivo', error);
    }
    return { raw, islands };
  }

  private async loadFromServer(organizationId: string): Promise<void> {
    const { raw, islands } = await this.download(organizationId);
    this.islands.set(islands);
    if (islands.length === 0) {
      this.error.set(raw.isles.length === 0
        ? 'Tu estación aún no tiene islas. Créalas en FullSuit.'
        : 'Hay islas, pero ninguna tiene mangueras configuradas (con número y artículo). Configúralas en FullSuit.');
    }
  }

  private async loadFromDevice(organizationId: string, reason: string): Promise<void> {
    let snapshot: StationSnapshot | null = null;
    try {
      snapshot = await this.store.load(organizationId);
    } catch (error) {
      console.warn('[Station] no se pudieron leer las islas guardadas', error);
    }
    if (snapshot && snapshot.islands.length > 0) {
      this.islands.set(snapshot.islands);
      this.notice.set(`${reason}. Mostrando las islas guardadas (actualizadas el ${formatDate(snapshot.fetchedAt)}).`);
    } else {
      this.islands.set([]);
      this.error.set(`${reason}, y no hay islas guardadas en este equipo.`);
    }
  }
}

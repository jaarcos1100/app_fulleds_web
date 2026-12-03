import { Injectable, inject } from '@angular/core';
import { RestrictionApiService, SaleRestriction } from '../api/restriction-api.service';
import { NetworkService } from './network.service';
import { StorageService } from './storage.service';

/** Cuántas consultas sueltas (cliente + placa) se guardan por organización (al pasarse se descartan las más viejas). */
const MAX_OBSERVED = 500;
/** Pasado este tiempo, una sincronización sin pedirlo expresamente baja todo de nuevo en vez de solo los cambios. */
const FULL_REFRESH_MS = 24 * 60 * 60 * 1000;

const NONE: SaleRestriction = { typeSold: 'none', isVale: false, isCupo: false, requirePrint: false };

interface Observed {
  restriction: SaleRestriction;
  savedAt: number;
}

/** Lo que se guarda en el equipo de las restricciones de una organización. */
interface RestrictionBook {
  /** Ya se hizo una descarga completa: quien no aparece en `clients` ni en `plaques` no tiene restricción. */
  complete: boolean;
  /** Hora del servidor de la última descarga (el `since` de la próxima) y hora local en que se hizo. */
  since: string | null;
  downloadedAt: number;
  /** Restricción de cada cliente (por id) y restricción propia de cada placa (en mayúsculas). */
  clients: Record<string, SaleRestriction>;
  plaques: Record<string, SaleRestriction>;
  /** Respuestas sueltas de `effective`, para equipos que aún no han hecho la descarga completa. */
  observed: Record<string, Observed>;
}

const emptyBook = (): RestrictionBook =>
  ({ complete: false, since: null, downloadedAt: 0, clients: {}, plaques: {}, observed: {} });

/**
 * Restricciones de venta, también sin conexión. Al abrir la sesión y el turno (y al volver la conexión) se descargan todas las
 * de la organización en una sola llamada y se guardan en el equipo: la de cada cliente y la propia de cada placa. Con ellas se
 * calcula la restricción como lo hace el servidor (la de la placa si tiene una propia y, si no, la del cliente; quien no
 * aparece no tiene ninguna). Mientras no haya una descarga completa, solo se conocen las que se consultaron una a una con conexión.
 */
@Injectable({ providedIn: 'root' })
export class RestrictionService {
  private api = inject(RestrictionApiService);
  private network = inject(NetworkService);
  private storage = inject(StorageService);

  private downloading?: Promise<void>;

  /**
   * Restricción guardada para ese cliente y placa, o undefined si el equipo no puede saberla (no hay descarga completa y
   * tampoco se consultó nunca esa combinación).
   */
  cached(organizationId: string, clientId: string, plaque?: string): SaleRestriction | undefined {
    const book = this.load(organizationId);
    const plate = this.plate(plaque);
    const own = plate ? book.plaques[plate] : undefined;
    if (own) {
      return own;
    }
    const ofClient = book.clients[clientId];
    if (ofClient) {
      return ofClient;
    }
    if (book.complete) {
      return NONE;
    }
    return book.observed[this.key(clientId, plaque)]?.restriction;
  }

  /**
   * La restricción con la que se vende. Con conexión se consulta al servidor (y se anota); si no hay conexión o la consulta
   * falla, se calcula con lo guardado. Devuelve undefined si no hay forma de saberla. Nunca lanza.
   */
  async effective(organizationId: string, clientId: string, plaque?: string): Promise<SaleRestriction | undefined> {
    if (this.network.online()) {
      try {
        const restriction = await this.api.effective(organizationId, clientId, plaque);
        this.observe(organizationId, clientId, plaque, restriction);
        return restriction;
      } catch (error) {
        console.warn('[Restrictions] no se pudo consultar la restricción, se usa la guardada', error);
      }
    }
    return this.cached(organizationId, clientId, plaque);
  }

  /**
   * Descarga las restricciones de la organización y las guarda. Es completa si nunca se hizo una, si se pide (`full`, al
   * abrir sesión o turno) o si la última tiene más de un día; si no, baja solo lo que cambió desde la anterior. Sin conexión no
   * hace nada. Si ya hay una descarga en curso se espera a esa. Nunca lanza.
   */
  sync(organizationId: string, full = false): Promise<void> {
    this.downloading ??= this.download(organizationId, full).finally(() => (this.downloading = undefined));
    return this.downloading;
  }

  private async download(organizationId: string, full: boolean): Promise<void> {
    if (!this.network.online()) {
      return;
    }
    const book = this.load(organizationId);
    const everything = full || !book.complete || !book.since || Date.now() - book.downloadedAt > FULL_REFRESH_MS;
    try {
      const result = await this.api.listAll(organizationId, everything ? undefined : book.since!);
      const current = this.load(organizationId); // puede haber cambiado mientras se descargaba (una consulta suelta)
      const next: RestrictionBook = {
        ...current,
        // en una descarga completa lo que ya no llega se borra; en una de cambios se suma o se quita lo que cambió
        clients: result.full ? {} : { ...current.clients },
        plaques: result.full ? {} : { ...current.plaques },
        complete: result.full || current.complete,
        since: result.serverTime,
        downloadedAt: Date.now()
      };
      for (const item of result.clients) {
        next.clients[item.clientId] = item.restriction;
      }
      for (const item of result.vehicles) {
        if (item.removed) {
          delete next.plaques[item.plaque];
        } else {
          next.plaques[item.plaque] = item.restriction;
        }
      }
      this.save(organizationId, next);
    } catch (error) {
      console.warn('[Restrictions] no se pudieron descargar las restricciones', error);
    }
  }

  private key(clientId: string, plaque?: string): string {
    return `${clientId}|${this.plate(plaque)}`;
  }

  private plate(plaque?: string): string {
    return plaque?.trim().toUpperCase() ?? '';
  }

  private storageKey(organizationId: string): string {
    return `restriction-book.${organizationId}`;
  }

  private load(organizationId: string): RestrictionBook {
    return { ...emptyBook(), ...this.storage.get<Partial<RestrictionBook>>(this.storageKey(organizationId), {}) };
  }

  private save(organizationId: string, book: RestrictionBook): void {
    this.storage.set(this.storageKey(organizationId), book);
  }

  /** Anota una respuesta de `effective`; solo sirve mientras no haya descarga completa, pero no estorba después. */
  private observe(organizationId: string, clientId: string, plaque: string | undefined, restriction: SaleRestriction): void {
    const book = this.load(organizationId);
    const all = { ...book.observed, [this.key(clientId, plaque)]: { restriction, savedAt: Date.now() } };
    const entries = Object.entries(all);
    const kept = entries.length > MAX_OBSERVED
      ? entries.sort((a, b) => b[1].savedAt - a[1].savedAt).slice(0, MAX_OBSERVED)
      : entries;
    this.save(organizationId, { ...book, observed: Object.fromEntries(kept) });
  }
}

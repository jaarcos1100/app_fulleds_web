import { Injectable, inject, signal } from '@angular/core';
import { toApiError } from '../api/api-error';
import { BasketApiService } from '../api/basket-api.service';
import { BASKET_STORE } from '../db/basket-store';
import { BasketProduct, BasketSnapshot } from '../models';
import { AuthService } from './auth.service';
import { NetworkService } from './network.service';

/** "Sin conexión." → "Sin conexión" (para poder armar frases). */
const withoutFinalDot = (text: string) => text.replace(/\.$/, '');

const formatDate = (milliseconds: number) =>
  new Date(milliseconds).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });

/**
 * Catálogo de canastilla de la estación (artículos con su valor y stock). Con conexión se descarga del backend y se
 * guarda en el dispositivo; sin conexión (o si el servidor falla) se muestra el último guardado.
 */
@Injectable({ providedIn: 'root' })
export class BasketCatalogService {
  private api = inject(BasketApiService);
  private store = inject(BASKET_STORE);
  private auth = inject(AuthService);
  private network = inject(NetworkService);

  readonly products = signal<BasketProduct[]>([]);
  readonly loading = signal(false);
  /** Hay un problema y no hay productos que mostrar. Mensaje listo para el usuario. */
  readonly error = signal('');
  /** Aviso que no impide trabajar (por ejemplo: se muestra el catálogo guardado). */
  readonly notice = signal('');

  /** Carga el catálogo. Nunca lanza: el resultado queda en las señales. Si ya hay una carga en curso, no hace nada. */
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
        this.products.set([]);
        this.error.set('Tu sesión no tiene una organización asignada. Cierra sesión e inicia de nuevo.');
        return;
      }

      let reason: string;
      if (this.network.online()) {
        try {
          await this.loadFromServer(organizationId);
          return;
        } catch (error) {
          const apiError = toApiError(error, 'No fue posible cargar la canastilla.');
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

  private async loadFromServer(organizationId: string): Promise<void> {
    const products = await this.api.catalog(organizationId);
    const snapshot: BasketSnapshot = { organizationId, products, fetchedAt: Date.now() };
    try {
      await this.store.save(snapshot);
    } catch (error) {
      console.warn('[Basket] no se pudo guardar la canastilla en el dispositivo', error);
    }
    this.products.set(products);
    if (products.length === 0) {
      this.error.set('Tu canastilla aún no tiene productos. Créalos en FullSuit.');
    }
  }

  private async loadFromDevice(organizationId: string, reason: string): Promise<void> {
    let snapshot: BasketSnapshot | null = null;
    try {
      snapshot = await this.store.load(organizationId);
    } catch (error) {
      console.warn('[Basket] no se pudo leer la canastilla guardada', error);
    }
    if (snapshot && snapshot.products.length > 0) {
      this.products.set(snapshot.products);
      this.notice.set(`${reason}. Mostrando la canastilla guardada (actualizada el ${formatDate(snapshot.fetchedAt)}).`);
    } else {
      this.products.set([]);
      this.error.set(`${reason}, y no hay canastilla guardada en este equipo.`);
    }
  }
}

import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { BasketProduct } from '../models';
import { ApiError, toApiError } from './api-error';

const REQUEST_TIMEOUT_MS = 15_000;

/** Artículo de la canastilla tal como lo devuelve `GET /station/canastilla/:idOrganization/catalog`. */
export interface RawBasketItem {
  _id?: string;
  product?: { name?: string | null } | null;
  unit_value?: number | string | null;
  /** Unidades que hay en la canastilla. */
  quantity?: number | string | null;
  available?: boolean;
}

/** Catálogo de canastilla de la estación (módulo station del backend FullSuit). */
@Injectable({ providedIn: 'root' })
export class BasketApiService {
  private http = inject(HttpClient);

  /**
   * Artículos de la canastilla disponibles para la venta (los ocultos no vienen), con su valor y el stock de la
   * canastilla. Solo lee. Lanza ApiError (con `code`), incluido `NETWORK` si no hay servidor.
   */
  async catalog(organizationId: string): Promise<BasketProduct[]> {
    if (!environment.apiUrl) {
      throw new ApiError('NOT_CONFIGURED');
    }
    try {
      const response = await firstValueFrom(
        this.http.get<{ success: boolean; body: { items: RawBasketItem[] } }>(
          `${environment.apiUrl}/station/canastilla/${encodeURIComponent(organizationId)}/catalog`)
          .pipe(timeout(REQUEST_TIMEOUT_MS)));
      if (!Array.isArray(response?.body?.items)) {
        throw new ApiError('UNKNOWN', 'La respuesta del servidor no tiene el formato esperado.');
      }
      return mapBasketItems(response.body.items);
    } catch (error) {
      throw toApiError(error, 'No fue posible cargar la canastilla.');
    }
  }
}

/**
 * Deja solo los artículos que se pueden mostrar (con id, nombre y valor mayor que 0). El servidor no manda el impuesto
 * de cada artículo, así que se muestra el valor de venta tal cual (`tax` en 0).
 */
export function mapBasketItems(items: RawBasketItem[]): BasketProduct[] {
  const products: BasketProduct[] = [];
  for (const item of items) {
    const name = item.product?.name?.trim();
    const price = Number(item.unit_value);
    if (!item._id || !name || !(price > 0)) {
      continue;
    }
    const stock = Number(item.quantity);
    products.push({
      id: item._id,
      name,
      price,
      tax: 0,
      ...(Number.isFinite(stock) ? { stock } : {}),
      available: item.available ?? !(stock <= 0)
    });
  }
  return products;
}

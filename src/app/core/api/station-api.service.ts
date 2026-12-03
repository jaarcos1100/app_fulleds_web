import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiError, toApiError } from './api-error';

const REQUEST_TIMEOUT_MS = 15_000;

/**
 * Forma de los datos de `GET /station/list/:idOrganization` (módulo station del backend FullSuit).
 * Las mangueras "nacen sin id ni artículo": hasta que se configuran, `id_hose` e `item` no vienen.
 */
export interface RawHose {
  _id?: string;
  id_hose?: number | null;
  /** Posición dentro del lado. */
  position?: number;
  item?: { unit_value?: number | string | null; product?: { name?: string | null } | null } | null;
}

export interface RawSide {
  id_side?: number;
  hoses?: RawHose[];
}

export interface RawPump {
  _id?: string;
  id_pump: number;
  name?: string;
  /** [lado 1, lado 2] */
  sides?: RawSide[];
}

export interface RawIsle {
  _id?: string;
  id_isle: number;
  name: string;
  /** 1 activada, 2 desactivada. */
  status?: number;
  /** Quién tiene el turno abierto en la isla, o `null` si está libre. */
  occupied?: { user?: string; since?: string } | null;
  pumps?: RawPump[];
}

export interface StationListResponse {
  isles: RawIsle[];
}

/** Llamadas al módulo de estaciones del backend (islas, surtidores, lados y mangueras). */
@Injectable({ providedIn: 'root' })
export class StationApiService {
  private http = inject(HttpClient);

  /** Islas de la estación de la organización. Lanza ApiError (con `code`), incluido `NETWORK` si no hay servidor. */
  async list(organizationId: string): Promise<StationListResponse> {
    if (!environment.apiUrl) {
      throw new ApiError('NOT_CONFIGURED');
    }
    try {
      const response = await firstValueFrom(
        this.http.get<{ success: boolean; body: StationListResponse }>(
          `${environment.apiUrl}/station/list/${encodeURIComponent(organizationId)}`)
          .pipe(timeout(REQUEST_TIMEOUT_MS)));
      if (!Array.isArray(response?.body?.isles)) {
        throw new ApiError('UNKNOWN', 'La respuesta del servidor no tiene el formato esperado.');
      }
      return response.body;
    } catch (error) {
      throw toApiError(error, 'No fue posible cargar las islas.');
    }
  }
}

import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { HoseVolume } from '../models';
import { ApiError, toApiError } from './api-error';

const REQUEST_TIMEOUT_MS = 15_000;

/** Turno (`SessionPos`) tal como lo devuelve el backend. */
export interface RawShift {
  _id: string;
  date_init?: string;
}

/** Resultado del cierre: el aviso de lecturas inválidas, si lo hubo, y el ticket de cierre que imprime el datáfono. */
export interface ShiftCloseResult {
  warning?: string;
  /**
   * Ticket de cierre tal como lo lee el plugin (`{ body: { shift, data } }`); la app lo imprime sin tocarlo. No viene si el
   * servidor no lo pudo armar (el turno se cierra igual).
   */
  ticket?: unknown;
}

/** Abrir/cerrar el turno del islero en el backend de FullSuit (módulo station/shift y sessionPos). */
@Injectable({ providedIn: 'root' })
export class ShiftApiService {
  private http = inject(HttpClient);

  /**
   * Abre el turno en una isla. Repetir la llamada con el mismo `clientId` devuelve el mismo turno (no lo duplica).
   * `hoses` son las lecturas iniciales de los contadores (FullEDS Lite no las lee del surtidor: las digita el islero).
   * Lanza ApiError: `ISLE_BUSY`, `SHIFT_ALREADY_OPEN`, `ISLE_DISABLED`... o `NETWORK` si no hay servidor.
   */
  async open(organizationId: string, isleKey: string, clientId: string, hoses?: HoseVolume[]): Promise<RawShift> {
    this.assertConfigured();
    try {
      const response = await firstValueFrom(
        this.http.post<{ success: boolean; body: { session: RawShift } }>(
          `${environment.apiUrl}/station/shift/open/${encodeURIComponent(organizationId)}`,
          { isle: isleKey, client_id: clientId, ...(hoses ? { hoses } : {}) })
          .pipe(timeout(REQUEST_TIMEOUT_MS)));
      const session = response?.body?.session;
      if (!session?._id) {
        throw new ApiError('UNKNOWN', 'La respuesta del servidor no tiene el formato esperado.');
      }
      return session;
    } catch (error) {
      throw toApiError(error, 'No fue posible abrir el turno.');
    }
  }

  /**
   * Cierra el turno de islero, con las lecturas finales de los contadores si se tomaron (módulo station/shift: las
   * guarda y las cruza con lo vendido). Repetir el cierre con las mismas lecturas devuelve el mismo resultado.
   * Como en FullEDS Lite, el cierre no se bloquea por las lecturas: si alguna no es válida el servidor cierra igual y
   * responde `body.warning` (`READINGS_INVALID`); `warning` trae ese aviso. Lanza ApiError (`NETWORK` si no hay servidor).
   */
  async close(organizationId: string, serverId: string, hoses?: HoseVolume[]): Promise<ShiftCloseResult> {
    this.assertConfigured();
    try {
      const response = await firstValueFrom(
        this.http.post<{ body?: { warning?: string; ticket?: unknown } }>(
          `${environment.apiUrl}/station/shift/close/${encodeURIComponent(organizationId)}/${encodeURIComponent(serverId)}`,
          hoses ? { hoses } : {})
          .pipe(timeout(REQUEST_TIMEOUT_MS)));
      const warning = response?.body?.warning;
      const ticket = response?.body?.ticket;
      return { ...(warning ? { warning } : {}), ...(ticket ? { ticket } : {}) };
    } catch (error) {
      throw toApiError(error, 'No fue posible cerrar el turno.');
    }
  }

  private assertConfigured(): void {
    if (!environment.apiUrl) {
      throw new ApiError('NOT_CONFIGURED');
    }
  }
}

import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiError, toApiError } from './api-error';
import type { RawClient } from './client-api.service';

const REQUEST_TIMEOUT_MS = 30_000;

/** Un cambio del historial. Del cliente (`entity: 'client'`), `id` trae el documento completo, o null si ya no existe. */
export interface RawChange {
  entity: string;
  action: string;
  id: RawClient | null;
}

export interface RawMigration {
  version: number;
  changes: RawChange[];
}

/**
 * Historial de cambios de la organización en el backend (módulo `migration`), el mismo que usa FullSuit offline:
 * cada alta o edición queda con un número de versión, y la app pide solo lo posterior a la última que aplicó.
 */
@Injectable({ providedIn: 'root' })
export class MigrationApiService {
  private http = inject(HttpClient);

  /** Última versión del historial de la organización (0 si todavía no tiene cambios). */
  async lastVersion(organizationId: string): Promise<number> {
    const body = await this.get<{ migration: { version?: number } | null }>(
      `/migration/getLastMigration/organization/${encodeURIComponent(organizationId)}`);
    return Number(body.migration?.version) || 0;
  }

  /** Una página de cambios posteriores a `version` (la primera página es la 0). */
  async changesAfter(organizationId: string, version: number, page: number, limit: number): Promise<RawMigration[]> {
    const body = await this.get<{ migrationPopulated: RawMigration[] }>(
      `/migration/listLastsMigrations2/organization/${encodeURIComponent(organizationId)}/version/${version}`,
      { page, limit });
    if (!Array.isArray(body.migrationPopulated)) {
      throw new ApiError('UNKNOWN', 'La respuesta del servidor no tiene el formato esperado.');
    }
    return body.migrationPopulated;
  }

  private async get<T>(path: string, params?: Record<string, number>): Promise<T> {
    if (!environment.apiUrl) {
      throw new ApiError('NOT_CONFIGURED');
    }
    try {
      const response = await firstValueFrom(
        this.http.get<{ success: boolean; body: T }>(`${environment.apiUrl}${path}`, { params })
          .pipe(timeout(REQUEST_TIMEOUT_MS)));
      if (!response?.body) {
        throw new ApiError('UNKNOWN', 'La respuesta del servidor no tiene el formato esperado.');
      }
      return response.body;
    } catch (error) {
      throw toApiError(error, 'No fue posible consultar los cambios del servidor.');
    }
  }
}

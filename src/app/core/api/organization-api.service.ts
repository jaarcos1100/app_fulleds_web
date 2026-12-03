import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiError, toApiError } from './api-error';

const REQUEST_TIMEOUT_MS = 30_000;

/** Datos de la organización de la sesión (`GET /organization/find_by_id/:id`). */
@Injectable({ providedIn: 'root' })
export class OrganizationApiService {
  private http = inject(HttpClient);

  /** Correo de la organización, o null si no tiene uno válido. */
  async email(organizationId: string): Promise<string | null> {
    if (!environment.apiUrl) {
      throw new ApiError('NOT_CONFIGURED');
    }
    try {
      const response = await firstValueFrom(
        this.http.get<{ body?: { organization?: { email?: string } } }>(`${environment.apiUrl}/organization/find_by_id/${organizationId}`)
          .pipe(timeout(REQUEST_TIMEOUT_MS)));
      const email = response?.body?.organization?.email?.trim().toLowerCase();
      return email && email.includes('@') ? email : null;
    } catch (error) {
      throw toApiError(error, 'No fue posible cargar los datos de la organización.');
    }
  }
}

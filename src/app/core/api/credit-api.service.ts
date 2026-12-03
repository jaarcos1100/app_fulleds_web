import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiError, toApiError } from './api-error';

const REQUEST_TIMEOUT_MS = 15_000;

/** Cupo (crédito) de los clientes de la estación en el backend de FullSuit (módulo station/credit). */
@Injectable({ providedIn: 'root' })
export class CreditApiService {
  private http = inject(HttpClient);

  /**
   * Saldo del cupo de un cliente, en pesos: lo que le queda para las ventas a cupo. Solo lee.
   * Lanza ApiError (con `code`), incluido `NETWORK` si no hay servidor.
   */
  async balance(organizationId: string, clientId: string): Promise<number> {
    if (!environment.apiUrl) {
      throw new ApiError('NOT_CONFIGURED');
    }
    try {
      const response = await firstValueFrom(
        this.http.get<{ success: boolean; body: { credit?: number } }>(
          `${environment.apiUrl}/station/credit/${encodeURIComponent(organizationId)}/client/${encodeURIComponent(clientId)}`)
          .pipe(timeout(REQUEST_TIMEOUT_MS)));
      const credit = Number(response?.body?.credit ?? 0);
      if (!Number.isFinite(credit)) {
        throw new ApiError('UNKNOWN', 'La respuesta del servidor no tiene el formato esperado.');
      }
      return credit;
    } catch (error) {
      throw toApiError(error, 'No fue posible consultar el cupo del cliente.');
    }
  }
}

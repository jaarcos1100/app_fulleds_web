import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Client } from '../models';
import { ApiError, toApiError } from './api-error';
import { RawClient, mapClient } from './client-api.service';

const REQUEST_TIMEOUT_MS = 15_000;

interface RawVehicle {
  plaque?: string;
  clients?: RawClient[];
}

/** Vehículos (placas) de la estación y sus clientes (módulo `station/vehicles` del backend). */
@Injectable({ providedIn: 'root' })
export class VehicleApiService {
  private http = inject(HttpClient);

  /**
   * Clientes registrados para la placa. Una placa puede tener varios. Lista vacía si la placa no está registrada.
   * Lanza ApiError (`NETWORK` si no hay servidor).
   */
  async clientsOfPlate(organizationId: string, plaque: string): Promise<Client[]> {
    if (!environment.apiUrl) {
      throw new ApiError('NOT_CONFIGURED');
    }
    try {
      const response = await firstValueFrom(
        this.http.get<{ success: boolean; body: { vehicles: RawVehicle[] } }>(
          `${environment.apiUrl}/station/vehicles/list/${encodeURIComponent(organizationId)}`,
          { params: { plaque, limit: 100 } })
          .pipe(timeout(REQUEST_TIMEOUT_MS)));
      if (!Array.isArray(response?.body?.vehicles)) {
        throw new ApiError('UNKNOWN', 'La respuesta del servidor no tiene el formato esperado.');
      }
      // el servidor busca placas que contengan el texto: aquí solo sirve la placa exacta
      const vehicle = response.body.vehicles.find(v => v.plaque?.toUpperCase() === plaque);
      return (vehicle?.clients ?? []).map(mapClient).filter((client): client is Client => client !== null);
    } catch (error) {
      throw toApiError(error, 'No fue posible consultar la placa.');
    }
  }
}

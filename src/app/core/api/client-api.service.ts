import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Client, ClientDraft } from '../models';
import { clientName } from '../utils/text';
import { ApiError, toApiError } from './api-error';

const REQUEST_TIMEOUT_MS = 30_000;

/** Motivos de rechazo al crear un cliente (`body.message` del backend) → texto para el usuario. */
const CLIENT_MESSAGES: Record<string, string> = {
  NIT_INVALID: 'el documento debe tener entre 6 y 12 dígitos',
  TYPE_NIT_INVALID: 'el tipo de documento no es válido',
  NAMES_INVALID: 'el nombre debe tener entre 3 y 120 caracteres',
  LAST_NAME_INVALID: 'el apellido debe tener entre 3 y 35 caracteres',
  EMAIL_INVALID: 'el correo no es válido',
  PHONE_INVALID: 'el teléfono no es válido',
  ADDRESS_INVALID: 'la dirección no es válida',
  DIGIT_VERIFICATION_INVALID: 'el dígito de verificación no es válido',
  LOCATION_INVALID: 'el municipio no es válido'
};

/** Cliente tal como lo devuelve el backend (solo lo que usa la app). */
export interface RawClient {
  _id?: string;
  names?: string | null;
  last_name?: string | null;
  /** Número en la base de datos (puede venir como texto en clientes extranjeros). */
  nit?: number | string | null;
}

export interface ClientPage {
  clients: RawClient[];
  /** Total de clientes de la organización (no de la página). */
  total: number;
}

/** Convierte un cliente del backend al de la app. Sin id o sin documento no se puede usar en una venta. */
export function mapClient(raw: RawClient): Client | null {
  const nit = raw.nit === undefined || raw.nit === null ? '' : String(raw.nit).trim();
  const name = clientName(raw.names, raw.last_name);
  return raw._id && nit ? { id: raw._id, nit, name: name || nit } : null;
}

/** Llamadas a los clientes del backend: la lista en `/client` y la creación en `/station/clients`. */
@Injectable({ providedIn: 'root' })
export class ClientApiService {
  private http = inject(HttpClient);

  /** Una página de clientes de la organización (la primera es la 0). Lanza ApiError, incluido `NETWORK`. */
  async list(organizationId: string, page: number, limit: number, regex?: string): Promise<ClientPage> {
    this.assertConfigured();
    try {
      const response = await firstValueFrom(
        this.http.get<{ success: boolean; body: ClientPage }>(
          `${environment.apiUrl}/client/listClientsOrganization/${encodeURIComponent(organizationId)}`,
          { params: { page, limit, ...(regex ? { regex } : {}) } })
          .pipe(timeout(REQUEST_TIMEOUT_MS)));
      if (!Array.isArray(response?.body?.clients)) {
        throw new ApiError('UNKNOWN', 'La respuesta del servidor no tiene el formato esperado.');
      }
      return { clients: response.body.clients, total: Number(response.body.total) || 0 };
    } catch (error) {
      throw toApiError(error, 'No fue posible cargar los clientes.');
    }
  }

  /**
   * Crea un cliente nacional en el módulo de la estación, que evita duplicados por documento: si ya existía uno con ese
   * documento devuelve ese mismo cliente (`exists: true`), así que repetir la llamada es seguro. Lanza ApiError:
   * `CLIENT_INVALID` si el servidor rechaza los datos (con el motivo), o `NETWORK` si no hay servidor.
   */
  async create(organizationId: string, draft: ClientDraft): Promise<Client> {
    this.assertConfigured();
    const body: Record<string, unknown> = {
      names: draft.names,
      email: draft.email,
      type_nit: draft.type_nit,
      nit: Number(draft.nit),
      phone: draft.phone,
      digitVerification: draft.digitVerification,
      location: draft.location,
      address: draft.address
    };
    if (draft.last_name?.trim()) {
      body['last_name'] = draft.last_name.trim();
    }
    try {
      const response = await firstValueFrom(
        this.http.post<{ success: boolean; body: { client: RawClient; exists?: boolean } }>(
          `${environment.apiUrl}/station/clients/${encodeURIComponent(organizationId)}`, body)
          .pipe(timeout(REQUEST_TIMEOUT_MS)));
      const client = response?.body?.client ? mapClient(response.body.client) : null;
      if (!client) {
        throw new ApiError('UNKNOWN', 'La respuesta del servidor no tiene el formato esperado.');
      }
      return client;
    } catch (error) {
      throw this.toCreateError(error);
    }
  }

  /** Los datos inválidos llegan como `body.message` con el código del campo (NIT_INVALID, EMAIL_INVALID...). */
  private toCreateError(error: unknown): ApiError {
    if (error instanceof HttpErrorResponse && (error.status === 400 || error.status === 404)) {
      const code = (error.error as { body?: { message?: unknown } } | null)?.body?.message;
      if (typeof code === 'string' && code) {
        return new ApiError('CLIENT_INVALID', CLIENT_MESSAGES[code] ?? `el servidor lo rechazó (${code})`);
      }
    }
    return toApiError(error, 'No fue posible crear el cliente.');
  }

  private assertConfigured(): void {
    if (!environment.apiUrl) {
      throw new ApiError('NOT_CONFIGURED');
    }
  }
}

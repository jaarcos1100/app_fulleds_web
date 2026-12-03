import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiError, toApiError } from './api-error';

const REQUEST_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 30_000;

/** Restricción de venta de un cliente o de una placa: qué tipo de venta se le ofrece en las islas. */
export interface SaleRestriction {
  /** `none` = sin restricción; `fe` = factura electrónica; `cupo` = cupo (o cupo libre si `isCupo`). */
  typeSold: 'none' | 'fe' | 'cupo';
  /** Solo en `fe`: la factura sale como vale, con el medio de pago `valePaymentMethod`. */
  isVale: boolean;
  valePaymentMethod?: number;
  /** Solo en `cupo`: las ventas son de cupo libre. */
  isCupo: boolean;
  /** La impresión es obligatoria. */
  requirePrint: boolean;
}

interface RawRestriction {
  type_sold?: string;
  is_vale?: boolean;
  vale_payment_method?: number | null;
  is_cupo?: boolean;
  require_print?: boolean;
}

/** Restricciones de venta del backend de FullSuit (módulo station/restriction). */
@Injectable({ providedIn: 'root' })
export class RestrictionApiService {
  private http = inject(HttpClient);

  /**
   * Restricción con la que se vende: la de la placa si tiene una propia y, si no, la del cliente. Solo lee.
   * Lanza ApiError (con `code`), incluido `NETWORK` si no hay servidor.
   */
  async effective(organizationId: string, clientId: string, plaque?: string): Promise<SaleRestriction> {
    if (!environment.apiUrl) {
      throw new ApiError('NOT_CONFIGURED');
    }
    const plate = plaque?.trim() ? `/${encodeURIComponent(plaque.trim().toUpperCase())}` : '';
    try {
      const response = await firstValueFrom(
        this.http.get<{ success: boolean; body: { restriction?: RawRestriction } }>(
          `${environment.apiUrl}/station/restriction/${encodeURIComponent(organizationId)}/effective/${encodeURIComponent(clientId)}${plate}`)
          .pipe(timeout(REQUEST_TIMEOUT_MS)));
      const raw = response?.body?.restriction;
      if (!raw || typeof raw !== 'object') {
        throw new ApiError('UNKNOWN', 'La respuesta del servidor no tiene el formato esperado.');
      }
      return mapRestriction(raw);
    } catch (error) {
      throw toApiError(error, 'No fue posible consultar la restricción del cliente.');
    }
  }

  /**
   * Descarga las restricciones de la organización en una sola respuesta, para tenerlas sin conexión. Sin `since` llegan todas las
   * vigentes; con `since` (el `serverTime` de la descarga anterior) solo lo creado o cambiado desde entonces. Lanza ApiError.
   */
  async listAll(organizationId: string, since?: string): Promise<RestrictionDownload> {
    if (!environment.apiUrl) {
      throw new ApiError('NOT_CONFIGURED');
    }
    try {
      const response = await firstValueFrom(
        this.http.get<{ success: boolean; body: RawDownload }>(
          `${environment.apiUrl}/station/restriction/${encodeURIComponent(organizationId)}/all`,
          { params: since ? { since } : {} })
          .pipe(timeout(DOWNLOAD_TIMEOUT_MS)));
      const body = response?.body;
      if (!body || !Array.isArray(body.clients) || !Array.isArray(body.vehicles) || typeof body.server_time !== 'string') {
        throw new ApiError('UNKNOWN', 'La respuesta del servidor no tiene el formato esperado.');
      }
      return {
        full: body.full === true,
        serverTime: body.server_time,
        clients: body.clients
          .filter(item => !!item?.client && !!item.restriction)
          .map(item => ({ clientId: String(item.client), restriction: mapRestriction(item.restriction!) })),
        vehicles: body.vehicles
          .filter(item => !!item?.plaque && !!item.restriction)
          .map(item => ({
            plaque: String(item.plaque).trim().toUpperCase(),
            restriction: mapRestriction(item.restriction!),
            removed: item.removed === true
          }))
      };
    } catch (error) {
      throw toApiError(error, 'No fue posible descargar las restricciones.');
    }
  }
}

/** Lo que devuelve la descarga masiva, ya en el formato de la app. */
export interface RestrictionDownload {
  /** Es la descarga completa (todo lo vigente), no solo los cambios. */
  full: boolean;
  /** Hora del servidor al empezar la consulta: es el `since` de la próxima. */
  serverTime: string;
  clients: { clientId: string; restriction: SaleRestriction }[];
  /** Restricciones propias de una placa; `removed` = la quitaron y vuelve a heredar la del cliente. */
  vehicles: { plaque: string; restriction: SaleRestriction; removed: boolean }[];
}

interface RawDownload {
  full?: boolean;
  server_time?: string;
  clients?: { client?: string; restriction?: RawRestriction }[];
  vehicles?: { plaque?: string; restriction?: RawRestriction; removed?: boolean }[];
}

export function mapRestriction(raw: RawRestriction): SaleRestriction {
  const typeSold = raw.type_sold === 'fe' || raw.type_sold === 'cupo' ? raw.type_sold : 'none';
  const method = Number(raw.vale_payment_method);
  return {
    typeSold,
    isVale: typeSold === 'fe' && !!raw.is_vale,
    ...(typeSold === 'fe' && raw.is_vale && Number.isFinite(method) && raw.vale_payment_method !== null ? { valePaymentMethod: method } : {}),
    isCupo: typeSold === 'cupo' && !!raw.is_cupo,
    requirePrint: !!raw.require_print
  };
}

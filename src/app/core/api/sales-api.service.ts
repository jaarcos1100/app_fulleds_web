import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Invoice } from '../models';
import { BasketSaleBody, IsleSaleBody } from '../utils/sale-payload';
import { ApiError, toApiError } from './api-error';
import { mapResolution, RawResolution } from './print-profile-api.service';

// Una factura electrónica espera la respuesta de la DIAN: puede tardar más que las demás llamadas.
const REQUEST_TIMEOUT_MS = 60_000;

/** Motivos de rechazo de una venta (`body.message` del backend) → texto para el usuario. */
const SALE_MESSAGES: Record<string, string> = {
  ISLE_MISMATCH: 'el turno abierto es de otra isla',
  SHIFT_NOT_OPEN: 'no hay un turno abierto en la isla',
  SHIFT_NOT_FOUND: 'el turno de la venta no existe en el servidor o es de otro usuario',
  SHIFT_TOO_OLD: 'el turno de la venta se cerró hace más de 72 horas',
  SHIFT_CLIENT_ID_INVALID: 'el identificador del turno no es válido',
  VEHICLE_NOT_FOUND: 'la placa no está registrada para ese cliente',
  PLAQUE_REQUIRED: 'falta la placa',
  CLIENT_INVALID: 'el cliente no es válido',
  CLIENT_NOT_FOUND: 'el cliente no existe en el servidor',
  CLIENT_FINAL_CONSUMER: 'la factura electrónica necesita un cliente distinto al consumidor final',
  CLIENT_FINAL_CONSUMER_QUOTA: 'al consumidor final solo se le vende en POS o factura electrónica, no a cupo ni a cupo libre',
  ELECTRONIC_INVOICE_FAILED: 'la DIAN no aceptó la factura electrónica',
  POS_RESOLUTION_NOT_FOUND: 'no hay una resolución POS habilitada',
  POS_RESOLUTION_EXPIRED: 'la resolución POS venció',
  POS_RESOLUTION_EXHAUSTED: 'la resolución POS se agotó',
  ELECTRONIC_RESOLUTION_NOT_FOUND: 'no hay una resolución electrónica habilitada',
  ELECTRONIC_RESOLUTION_EXPIRED: 'la resolución electrónica venció',
  ELECTRONIC_RESOLUTION_EXHAUSTED: 'la resolución electrónica se agotó',
  HOSE_NOT_FOUND: 'la manguera ya no existe',
  ITEM_NOT_FOUND: 'el artículo ya no existe o no está disponible en la canastilla',
  FUEL_PRICE_INVALID: 'el combustible no tiene un precio válido',
  ITEMS_INVALID: 'los productos de la venta no son válidos',
  QUANTITY_INVALID: 'la cantidad de un producto no es válida',
  ITEM_PRICE_INVALID: 'un producto de la canastilla no tiene un precio válido',
  INSUFFICIENT_STOCK: 'no alcanza el stock de la canastilla',
  NOT_ENOUGH_CREDIT: 'el cliente no tiene cupo suficiente',
  PAY_TYPE_INVALID: 'el medio de pago no es válido',
  SALE_AMOUNT_INVALID: 'la venta debe tener el valor o el volumen, uno solo'
};

/** Primer texto que explica el rechazo en la respuesta de la DIAN (su formato no es fijo, así que se busca). */
export function dianReason(detail: unknown, depth = 0): string {
  if (typeof detail === 'string') {
    return detail.trim().slice(0, 200);
  }
  if (!detail || typeof detail !== 'object' || depth > 4) {
    return '';
  }
  const record = detail as Record<string, unknown>;
  for (const key of ['message', 'mensaje', 'error', 'errors', 'detail', 'body']) {
    const value = Array.isArray(record[key]) ? (record[key] as unknown[])[0] : record[key];
    const found = value === undefined ? '' : dianReason(value, depth + 1);
    if (found) {
      return found;
    }
  }
  return '';
}

/** El servidor dice cuál artículo no alcanza y cuánto queda en la canastilla (`detail: { name, available }`). */
function stockReason(detail: unknown): string {
  const { name, available } = (detail ?? {}) as { name?: unknown; available?: unknown };
  return typeof name === 'string' && name && typeof available === 'number'
    ? `no alcanza el stock de ${name} (quedan ${available})`
    : SALE_MESSAGES['INSUFFICIENT_STOCK'];
}

const money = (value: number) => '$' + Math.round(value).toLocaleString('es-CO');

/** El servidor dice cuánto cupo le queda al cliente y cuánto vale la venta (`detail: { credit, total }`). */
function creditReason(detail: unknown): string {
  const { credit, total } = (detail ?? {}) as { credit?: unknown; total?: unknown };
  return typeof credit === 'number' && typeof total === 'number'
    ? `el cliente no tiene cupo suficiente (cupo ${money(credit)}, venta ${money(total)})`
    : SALE_MESSAGES['NOT_ENOUGH_CREDIT'];
}

/**
 * Un rechazo de negocio del servidor (400/404 con `body.message`) pasa a `SALE_REJECTED` con el motivo; lo demás
 * (sin red, error del servidor, sesión vencida) conserva su código para que se reintente.
 */
export function toSaleError(error: unknown): ApiError {
  if (error instanceof HttpErrorResponse && (error.status === 400 || error.status === 404)) {
    const body = (error.error as { body?: { message?: string; detail?: unknown } } | null)?.body;
    const code = body?.message;
    if (typeof code === 'string' && code) {
      const reason = code === 'INSUFFICIENT_STOCK' ? stockReason(body?.detail)
        : code === 'NOT_ENOUGH_CREDIT' ? creditReason(body?.detail)
        : SALE_MESSAGES[code] ?? `el servidor la rechazó (${code})`;
      // la DIAN dice por qué no aceptó la factura: se muestra junto al motivo
      const dian = code === 'ELECTRONIC_INVOICE_FAILED' ? dianReason(body?.detail) : '';
      return new ApiError('SALE_REJECTED', dian ? `${reason}: ${dian}` : reason, code);
    }
  }
  const apiError = toApiError(error, 'No fue posible enviar la venta.');
  if (apiError.code === 'UNKNOWN' && error instanceof HttpErrorResponse) {
    // un error que el servidor no clasificó: se muestra lo que dijo, para poder saber qué falló
    const text = serverText(error);
    return new ApiError('UNKNOWN', `No fue posible enviar la venta (HTTP ${error.status})${text ? `: ${text}` : '.'}`);
  }
  return apiError;
}

/**
 * Texto con que el servidor explica un error que no es de negocio: el backend manda el mensaje de la excepción como
 * `body` en texto, y un intermediario (el túnel, un proxy) puede responder una página HTML.
 */
function serverText(error: HttpErrorResponse): string {
  const payload = error.error as { body?: unknown } | string | null;
  const body = typeof payload === 'string' ? payload : payload?.body;
  const text = typeof body === 'string' ? body : dianReason(body);
  return text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}

interface RawInvoiceSale {
  numeration?: number;
  consecutive?: number;
  sale_resolution_prefix?: string;
  url_pdf?: string;
  url_xml?: string;
  /** Identificador público de la venta para la página de la factura en FullSuit (va en el QR). */
  idUuidQr?: string | null;
  /** Puntos que ganó la venta. */
  loyalty_points?: number | null;
}

/** Lo que acompaña a la venta en la respuesta: lo que lleva el recibo. */
export interface RawSaleExtras {
  /** Saldo de puntos de la placa después de la venta; null si no ganó puntos o es un reintento. */
  accumulated_points?: number | null;
  resolution?: RawResolution | null;
}

/**
 * Número de factura ("FE12" o "POS5") y enlaces, o nada si el servidor no dijo cuál es. Trae también la resolución con
 * que se numeró y los puntos (solo si la venta ganó puntos y el servidor dio el saldo de la placa).
 */
export function mapInvoice(sale?: RawInvoiceSale, extras: RawSaleExtras = {}): Invoice | undefined {
  // el número oficial es `consecutive`: el contador de la resolución que se manda a la DIAN y que muestra el administrativo.
  // `numeration` es un contador interno del servidor (última venta de la resolución + 1) que puede ir adelantado; solo se usa
  // si no viene `consecutive`
  const consecutive = sale?.consecutive ?? sale?.numeration;
  if (!sale || consecutive === undefined || consecutive === null) {
    return undefined;
  }
  const resolution = mapResolution(extras.resolution);
  const earned = sale.loyalty_points;
  const accumulated = extras.accumulated_points;
  const hasPoints = typeof earned === 'number' && earned > 0 && typeof accumulated === 'number' && Number.isFinite(accumulated);
  return {
    number: `${sale.sale_resolution_prefix ?? ''}${consecutive}`,
    ...(sale.url_pdf ? { pdfUrl: sale.url_pdf } : {}),
    ...(sale.url_xml ? { xmlUrl: sale.url_xml } : {}),
    ...(typeof sale.idUuidQr === 'string' && sale.idUuidQr ? { qrId: sale.idUuidQr } : {}),
    ...(resolution ? { resolution } : {}),
    ...(hasPoints ? { points: { sale: earned, accumulated } } : {})
  };
}

/** Ventas de la estación en el backend de FullSuit. */
@Injectable({ providedIn: 'root' })
export class SalesApiService {
  private http = inject(HttpClient);

  /**
   * Registra una venta de combustible del islero y devuelve la factura que el servidor le asignó (número y enlaces).
   * Repetir la llamada es seguro: con el mismo `client_sale_id` el servidor devuelve la venta ya registrada (`exists`).
   * Lanza ApiError (`SALE_REJECTED` si el servidor la rechaza).
   */
  createIsleSale(organizationId: string, body: IsleSaleBody): Promise<Invoice | undefined> {
    return this.post(`/station/sales/isle/${encodeURIComponent(organizationId)}`, body);
  }

  /**
   * Registra una venta de canastilla del islero: descuenta el stock de la canastilla y, como la de combustible, factura
   * y suma puntos. Si algún artículo no alcanza, el servidor rechaza la venta completa. Misma idempotencia y errores
   * que `createIsleSale`.
   */
  createBasketSale(organizationId: string, body: BasketSaleBody): Promise<Invoice | undefined> {
    return this.post(`/station/canastilla/${encodeURIComponent(organizationId)}/sales`, body);
  }

  private async post(path: string, body: IsleSaleBody | BasketSaleBody): Promise<Invoice | undefined> {
    if (!environment.apiUrl) {
      throw new ApiError('NOT_CONFIGURED');
    }
    try {
      const response = await firstValueFrom(
        this.http.post<{ body?: { sale?: RawInvoiceSale } & RawSaleExtras }>(`${environment.apiUrl}${path}`, body)
          .pipe(timeout(REQUEST_TIMEOUT_MS)));
      return mapInvoice(response?.body?.sale, response?.body ?? {});
    } catch (error) {
      throw toSaleError(error);
    }
  }
}

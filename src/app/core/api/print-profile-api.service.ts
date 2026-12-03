import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { BonusConfig, PrintProfile, ReceiptResolution } from '../models/receipt';
import { ApiError, toApiError } from './api-error';

const REQUEST_TIMEOUT_MS = 15_000;

/** Resolución como la entrega el backend (en `print-profile` y en la respuesta de la venta). */
export interface RawResolution {
  number?: string | number | null;
  prefix?: string | null;
  range_initial?: number | null;
  range_final?: number | null;
  valid_from?: string | null;
  valid_until?: string | null;
}

interface RawBonus {
  has_print_fuel?: boolean;
  fuel_print_rules?: { title?: string | null; amount?: number | null; copies?: number | null }[] | null;
  has_print_POS?: boolean;
  value_fidelity_POS?: number | null;
}

/** Forma de `GET /station/print-profile/:idOrganization` (módulo station del backend FullSuit). */
export interface RawPrintProfile {
  station?: { name?: string; nit?: string; address?: string; location?: string; phone?: string; email?: string } | null;
  resolutions?: { pos?: RawResolution | null; fe?: RawResolution | null } | null;
  bonus?: RawBonus | null;
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const finite = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** Resolución del backend → la del recibo; `undefined` si no hay o le falta lo que el recibo imprime. */
export function mapResolution(raw: RawResolution | null | undefined): ReceiptResolution | undefined {
  const rangeInitial = finite(raw?.range_initial);
  const rangeFinal = finite(raw?.range_final);
  const number = raw?.number === undefined || raw?.number === null ? '' : String(raw.number).trim();
  if (!raw || !number || rangeInitial === undefined || rangeFinal === undefined || !text(raw.valid_from)) {
    return undefined;
  }
  return {
    number,
    prefix: text(raw.prefix),
    rangeInitial,
    rangeFinal,
    validFrom: text(raw.valid_from),
    ...(text(raw.valid_until) ? { validUntil: text(raw.valid_until) } : {})
  };
}

function mapBonus(raw: RawBonus | null | undefined): BonusConfig {
  const rules = (raw?.fuel_print_rules ?? [])
    .map(rule => ({ title: text(rule?.title), amount: finite(rule?.amount), copies: finite(rule?.copies) }))
    .filter((rule): rule is { title: string; amount: number; copies: number } => rule.amount !== undefined)
    .map(rule => ({ ...rule, copies: rule.copies && rule.copies >= 1 ? Math.trunc(rule.copies) : 1 }));
  return {
    fuel: { enabled: raw?.has_print_fuel === true, rules },
    basket: { enabled: raw?.has_print_POS === true, value: finite(raw?.value_fidelity_POS) ?? 0 }
  };
}

/** `print-profile` del backend → los datos de impresión que se guardan en el equipo. */
export function mapPrintProfile(raw: RawPrintProfile): PrintProfile {
  const station = raw.station ?? {};
  const pos = mapResolution(raw.resolutions?.pos);
  const fe = mapResolution(raw.resolutions?.fe);
  const optional = (key: 'nit' | 'location' | 'address' | 'phone' | 'email') =>
    text(station[key]) ? { [key]: text(station[key]) } : {};
  return {
    station: {
      name: text(station.name),
      ...optional('nit'),
      ...optional('location'),
      ...optional('address'),
      ...optional('phone'),
      ...optional('email')
    },
    resolutions: { ...(pos ? { pos } : {}), ...(fe ? { fe } : {}) },
    bonus: mapBonus(raw.bonus)
  };
}

/** Datos fijos de impresión de la estación (encabezado, resoluciones y bono) en el backend de FullSuit. */
@Injectable({ providedIn: 'root' })
export class PrintProfileApiService {
  private http = inject(HttpClient);

  /** Lanza ApiError (con `code`), incluido `NETWORK` si no hay servidor. */
  async get(organizationId: string): Promise<PrintProfile> {
    if (!environment.apiUrl) {
      throw new ApiError('NOT_CONFIGURED');
    }
    try {
      const response = await firstValueFrom(
        this.http.get<{ success: boolean; body: RawPrintProfile }>(
          `${environment.apiUrl}/station/print-profile/${encodeURIComponent(organizationId)}`)
          .pipe(timeout(REQUEST_TIMEOUT_MS)));
      if (!response?.body?.station) {
        throw new ApiError('UNKNOWN', 'La respuesta del servidor no tiene el formato esperado.');
      }
      return mapPrintProfile(response.body);
    } catch (error) {
      throw toApiError(error, 'No fue posible cargar los datos de impresión.');
    }
  }
}

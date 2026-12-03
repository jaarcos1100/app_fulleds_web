import { Injectable, computed, inject } from '@angular/core';
import { Sale, SaleTypeCode } from '../models';
import { usesLocalClient } from '../utils/sale-payload';
import { ClientService } from './client.service';
import { SalesService } from './sales.service';
import { ShiftService } from './shift.service';

export type PendingKind = 'shift' | 'client' | 'sale';

/** Una cosa que el equipo tiene guardada y el servidor todavía no. */
export interface PendingItem {
  id: string;
  kind: PendingKind;
  title: string;
  detail: string;
  /** Por qué el servidor la rechazó en el último intento (sigue pendiente). */
  error?: string;
}

const SALE_TYPE_NAMES: Record<SaleTypeCode, string> = { pos: 'POS', fe: 'Factura electrónica', cupo: 'Cupo', cupo_libre: 'Cupo libre' };

const money = (value: number) => '$' + Math.round(value).toLocaleString('es-CO');
const when = (time: number) => new Date(time).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });

/**
 * Lo que falta por subir al servidor, en el orden en que se envía: turnos, clientes nuevos y ventas. Sirve para el
 * panel de sincronización y para el contador del indicador.
 */
@Injectable({ providedIn: 'root' })
export class PendingService {
  private sales = inject(SalesService);
  private clients = inject(ClientService);
  private shifts = inject(ShiftService);

  readonly items = computed<PendingItem[]>(() => [
    ...this.shifts.pendingShifts().map(shift => {
      const opened = !!shift.serverId;
      return {
        id: shift.clientId,
        kind: 'shift' as const,
        title: opened ? `Cerrar turno · ${shift.islandName}` : shift.closedAt ? `Abrir y cerrar turno · ${shift.islandName}` : `Abrir turno · ${shift.islandName}`,
        detail: shift.closedAt ? `Cerrado ${when(shift.closedAt)}` : `Abierto ${when(shift.openedAt)}`,
        ...(shift.syncError ? { error: shift.syncError } : {})
      };
    }),
    ...this.clients.pendingList().map(client => ({
      id: client.localId,
      kind: 'client' as const,
      title: client.name,
      detail: `Cliente nuevo · NIT/CC ${client.nit}`,
      ...(client.error ? { error: client.error } : {})
    })),
    ...this.sales.sales()
      .filter(sale => sale.status === 'done' && !sale.synced)
      .sort((a, b) => (a.doneAt ?? a.at) - (b.doneAt ?? b.at))
      .map(sale => this.saleItem(sale))
  ]);

  /** Lo que la sincronización puede enviar. */
  readonly count = computed(() => this.items().length);

  /** De ellos, los que el servidor rechazó y hay que revisar. */
  readonly rejectedCount = computed(() => this.items().filter(item => item.error).length);

  private saleItem(sale: Sale): PendingItem {
    const parts = [money(sale.total), sale.client?.name, sale.saleType ? SALE_TYPE_NAMES[sale.saleType] : undefined, when(sale.doneAt ?? sale.at)];
    // sin su cliente en el servidor no se puede enviar: espera a que el cliente se suba
    const waiting = usesLocalClient(sale) && !sale.syncError ? 'Espera a que se suba su cliente' : undefined;
    return {
      id: sale.id,
      kind: 'sale',
      title: `${sale.type === 'basket' ? 'Canastilla' : sale.product} · ${sale.plaque}`,
      detail: [...parts, waiting].filter(Boolean).join(' · '),
      ...(sale.syncError ? { error: sale.syncError } : {})
    };
  }
}

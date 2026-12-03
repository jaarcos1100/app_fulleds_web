import { Injectable, computed, signal, inject } from '@angular/core';
import {
  AuthorizeMode, CartLine, Client, Hose, Invoice, InvoiceDetails, Sale, SaleKind
} from '../models';
import { OUTBOX_STORE } from '../db/outbox-store';
import { uuid } from '../utils/crypto';
import { listChanges } from '../utils/list-changes';
import { AuthService } from './auth.service';
import { CatalogService } from './catalog.service';
import { ShiftService } from './shift.service';

/**
 * Ventas del dispositivo. Todo se guarda localmente (outbox) y se envía al backend
 * cuando hay conexión; el id lo genera el cliente para que reenviar no duplique.
 *
 * Se guardan en OUTBOX_STORE (en el teléfono, la base SQLite cifrada) y se cargan al arrancar la app con `init()`,
 * antes de la primera pantalla. En memoria están en señales; cada cambio se escribe en el equipo de inmediato.
 */
@Injectable({ providedIn: 'root' })
export class SalesService {
  private store = inject(OUTBOX_STORE);
  private catalog = inject(CatalogService);
  private auth = inject(AuthService);
  private shift = inject(ShiftService);

  readonly sales = signal<Sale[]>([]);
  /** manguera -> id de la venta abierta (autorizada y aún sin facturar) */
  readonly openByHose = signal<Record<number, string>>({});
  /** venta que se está resumiendo / facturando */
  readonly currentSaleId = signal<string | null>(null);

  readonly pendingCount = computed(() => this.sales().filter(s => s.status === 'done' && !s.synced).length);

  /** Ventas terminadas (de combustible o de canastilla) que faltan por enviar al servidor. */
  readonly pendingSendCount = computed(() => this.sales().filter(s => s.status === 'done' && !s.synced).length);

  /** Carga las ventas guardadas en el equipo. Se llama al arrancar la app (ver app.module). Nunca lanza. */
  async init(): Promise<void> {
    try {
      const saved = await this.store.loadSales();
      this.sales.set(saved.sales);
      this.openByHose.set(saved.openByHose);
    } catch (error) {
      console.warn('[Sales] no se pudieron cargar las ventas guardadas en el equipo', error);
    }
  }

  byId(id: string | null): Sale | undefined {
    return id ? this.sales().find(s => s.id === id) : undefined;
  }

  current(): Sale | undefined {
    return this.byId(this.currentSaleId());
  }

  history(kind: SaleKind): Sale[] {
    return this.sales().filter(s => s.type === kind && s.status === 'done').reverse();
  }

  /**
   * Autoriza una venta de combustible en la manguera. Lo que escribió el islero (dinero o volumen) manda y lo otro se
   * calcula con el precio. Sin conexión con el surtidor no hay modo Full.
   */
  authorizeFuel(hose: Hose, plaque: string, mode: Exclude<AuthorizeMode, '0'>, value: number): Sale {
    const price = hose.price;
    const volume = mode === '1' ? value / price : value;
    const total = mode === '1' ? value : value * price;
    const island = this.auth.island();
    const sale: Sale = {
      id: uuid(),
      type: 'fuel',
      product: hose.product,
      plaque,
      hose: hose.id,
      mode,
      isleKey: island?.key,
      pumpKey: island?.pumps.find(pump => pump.sides.some(side => side.some(h => h.id === hose.id)))?.key,
      hoseKey: hose.key,
      shiftId: this.shift.current()?.clientId,
      price,
      volume: Math.round(volume * 1000) / 1000,
      total: Math.round(total / 10) * 10,
      status: 'open',
      synced: false,
      at: Date.now(),
      island: this.auth.island()?.id ?? 0
    };
    this.updateSales(list => [...list, sale]);
    this.updateOpenByHose(map => ({ ...map, [hose.id]: sale.id }));
    this.currentSaleId.set(sale.id);
    return sale;
  }

  /** Crea la venta de canastilla con lo que hay en el carrito. */
  createBasketSale(lines: CartLine[], plaque: string, total: number): Sale {
    const sale: Sale = {
      id: uuid(),
      type: 'basket',
      product: 'CANASTILLA',
      plaque,
      total: Math.round(total),
      // con el impuesto de cada artículo: el recibo y el cobro por datáfono lo necesitan (el total ya lo incluye)
      items: lines.map(({ id, name, qty, price, tax }) => ({ id, name, qty, price, tax })),
      // la isla y el turno donde se vendió: el servidor liga la venta al turno abierto en esa isla
      isleKey: this.auth.island()?.key,
      shiftId: this.shift.current()?.clientId,
      status: 'open',
      synced: false,
      at: Date.now(),
      island: this.auth.island()?.id ?? 0
    };
    this.updateSales(list => [...list, sale]);
    this.currentSaleId.set(sale.id);
    return sale;
  }

  changePlaque(id: string, plaque: string): void {
    this.patch(id, { plaque });
  }

  /**
   * Termina la venta: queda guardada con su cliente y tipo, y la manguera queda libre. Con `keepCurrent` sigue siendo la
   * venta en curso (la pantalla de factura se queda para imprimir copias o cobrar por datáfono, pero la venta ya no se
   * puede volver a facturar aunque se recargue o se cierre la app).
   */
  complete(id: string, details: InvoiceDetails, keepCurrent = false): void {
    const sale = this.byId(id);
    if (!sale) {
      return;
    }
    this.patch(id, {
      ...details,
      status: 'done',
      printed: details.copies > 0,
      doneAt: Date.now()
    });
    if (sale.type === 'fuel' && sale.hose !== undefined) {
      const hoseId = sale.hose;
      this.updateOpenByHose(map => {
        const { [hoseId]: _removed, ...rest } = map;
        return rest;
      });
    }
    if (!keepCurrent) {
      this.currentSaleId.set(null);
    }
  }

  /** Copias impresas de una venta ya terminada (se imprimen después de guardarla). */
  setCopies(id: string, copies: number): void {
    this.patch(id, { copies, printed: copies > 0 });
  }

  /**
   * Un cliente creado en el equipo ya tiene su id definitivo del servidor: las ventas que lo usaban (con su id local)
   * pasan a usar el del servidor, para enviarlas con un cliente que sí existe allá.
   */
  replaceClientId(localId: string, serverClient: Client): void {
    if (!this.sales().some(s => s.client?.id === localId)) {
      return;
    }
    this.updateSales(list => list.map(s => (s.client?.id === localId ? { ...s, client: serverClient } : s)));
  }

  /** Hay ventas sin enviar que usan este cliente (creado en el equipo). */
  usesClient(id: string): boolean {
    return this.sales().some(s => s.status === 'done' && !s.synced && s.client?.id === id);
  }

  /** El servidor recibió la venta. */
  markSynced(id: string, invoice?: Invoice): void {
    this.patch(id, { synced: true, syncError: undefined, ...(invoice ? { invoice } : {}) });
  }

  /** El servidor rechazó la venta: se anota el motivo y sigue pendiente. */
  setSyncError(id: string, syncError: string): void {
    this.patch(id, { syncError });
  }

  private patch(id: string, changes: Partial<Sale>): void {
    this.updateSales(list => list.map(s => (s.id === id ? { ...s, ...changes } : s)));
  }

  /** Cambia la lista y guarda en el equipo solo las ventas nuevas o modificadas. */
  private updateSales(change: (list: Sale[]) => Sale[]): void {
    const before = this.sales();
    this.sales.update(change);
    const { changed } = listChanges(before, this.sales(), sale => sale.id);
    this.store.saveSales(changed).catch(error => console.warn('[Sales] no se pudieron guardar las ventas en el equipo', error));
  }

  private updateOpenByHose(change: (map: Record<number, string>) => Record<number, string>): void {
    this.openByHose.update(change);
    this.store.saveOpenByHose(this.openByHose())
      .catch(error => console.warn('[Sales] no se pudieron guardar las mangueras abiertas en el equipo', error));
  }
}

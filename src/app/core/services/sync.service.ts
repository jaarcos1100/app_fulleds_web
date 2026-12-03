import { Injectable, effect, signal, inject, untracked } from '@angular/core';
import { ApiError, isTransientError, toApiError } from '../api/api-error';
import { PrintProfileApiService } from '../api/print-profile-api.service';
import { SalesApiService } from '../api/sales-api.service';
import { Invoice, InvoiceDetails, Sale } from '../models';
import { saleBody, usesLocalClient } from '../utils/sale-payload';
import { AuthService } from './auth.service';
import { ClientService } from './client.service';
import { NetworkService } from './network.service';
import { PrintProfileService } from './print-profile.service';
import { RestrictionService } from './restriction.service';
import { SalesService } from './sales.service';
import { ShiftService } from './shift.service';
import { ToastService } from './toast.service';

/** Resultado de enviar las ventas pendientes. `stopped`: se cortó por falta de conexión o de servidor (se reintenta). */
interface SalesResult {
  stopped: boolean;
  /** El error que cortó el envío (si se cortó). */
  error?: ApiError;
  rejected: { sale: Sale; reason: string }[];
}

/** Qué pasó al emitir una factura de una vez. */
export type EmitResult =
  | { status: 'issued'; invoice?: Invoice }
  | { status: 'rejected'; reason: string }
  /** No se pudo intentar o no hubo respuesta: la venta se guarda y se envía en la próxima sincronización. */
  | { status: 'queued' };

/**
 * Envía al backend lo pendiente cuando hay conexión, en orden: clientes nuevos → abrir el turno → sus ventas → cerrar
 * el turno. Si el servidor rechaza la apertura de un turno, se detiene y se avisa.
 */
@Injectable({ providedIn: 'root' })
export class SyncService {
  private network = inject(NetworkService);
  private sales = inject(SalesService);
  private salesApi = inject(SalesApiService);
  private shift = inject(ShiftService);
  private auth = inject(AuthService);
  private clients = inject(ClientService);
  private restrictions = inject(RestrictionService);
  private printProfile = inject(PrintProfileService);
  private printProfileApi = inject(PrintProfileApiService);
  private toast = inject(ToastService);

  readonly syncing = signal(false);
  /** Por qué la última sincronización se cortó sin que el servidor rechazara nada; la sesión vencida pide volver a entrar. */
  readonly stopReason = signal<{ code: ApiError['code']; message: string } | undefined>(undefined);

  constructor() {
    // Al arrancar la app con la sesión guardada, o al iniciar sesión, se envía lo pendiente de una vez.
    effect(() => {
      const session = this.auth.session();
      if (session) {
        untracked(() => {
          void this.sync();
          void this.clients.sync();
          if (session.organizationId) {
            void this.restrictions.sync(session.organizationId, true);
            void this.refreshPrintProfile(session.organizationId);
          }
        });
      }
    });
    this.network.changes$.subscribe(online => {
      if (online) {
        this.toast.presentToastOk('Conexión recuperada');
      } else {
        this.toast.presentToastWarning('Modo sin conexión');
      }
      if (online) {
        void this.sync();
        void this.clients.sync();
        const organizationId = this.auth.session()?.organizationId;
        if (organizationId) {
          void this.restrictions.sync(organizationId);
          void this.refreshPrintProfile(organizationId);
        }
      }
    });
  }

  private running?: Promise<void>;

  /**
   * Envía lo pendiente. Si ya hay una sincronización en curso no empieza otra (esta termina con lo que ya llevaba).
   * Para quien necesita que lo suyo ya haya salido, `syncAndWait`.
   */
  sync(): Promise<void> {
    this.running ??= this.run().finally(() => (this.running = undefined));
    return this.running;
  }

  /** Espera a la sincronización en curso (si la hay) y hace otra completa, para que lo recién guardado también salga. */
  async syncAndWait(): Promise<void> {
    await this.running;
    await this.sync();
  }

  /**
   * Envía de una vez una venta que aún no se ha terminado (la factura electrónica con conexión), para que el islero vea
   * el resultado de la DIAN y pueda corregir si la rechazan. Antes sube lo que la venta necesita (cliente nuevo y turno).
   * No guarda nada: quien llama termina la venta según el resultado. Nunca lanza.
   */
  async emitNow(sale: Sale, details: InvoiceDetails): Promise<EmitResult> {
    const organizationId = this.auth.session()?.organizationId;
    if (!organizationId || !this.network.online()) {
      return { status: 'queued' };
    }
    await this.syncAndWait();

    // el cliente pudo cambiar de id al subirse
    const client = await this.clients.serverClientFor(details.client);
    const ready: Sale = { ...sale, ...details, client: client ?? details.client, status: 'done' };
    if (!client || !saleBody(ready) || !this.network.online()) {
      return { status: 'queued' };
    }
    try {
      return { status: 'issued', invoice: await this.post(organizationId, ready) };
    } catch (error) {
      const apiError = toApiError(error, 'No fue posible enviar la venta.');
      return isTransientError(apiError) ? { status: 'queued' } : { status: 'rejected', reason: apiError.message };
    }
  }

  /** Envía la venta por la ruta que le corresponde: la de canastilla tiene la suya. */
  private post(organizationId: string, sale: Sale): Promise<Invoice | undefined> {
    const body = saleBody(sale);
    if (!body) {
      throw new Error('La venta no tiene los datos que pide el servidor.');
    }
    return 'items' in body
      ? this.salesApi.createBasketSale(organizationId, body)
      : this.salesApi.createIsleSale(organizationId, body);
  }

  private async run(): Promise<void> {
    this.stopReason.set(undefined);
    const nothingPending =this.sales.pendingSendCount() === 0 && this.shift.pendingCount() === 0 && this.clients.pendingCount() === 0;
    if (!this.network.online() || nothingPending) {
      return;
    }
    this.syncing.set(true);
    this.stopReason.set(undefined);
    try {
      // Los clientes van antes que las ventas: una venta a un cliente creado en el equipo solo se puede enviar cuando
      // ese cliente ya existe en el servidor (sync() espera a que termine aunque ya hubiera una en curso).
      await this.clients.sync();

      const rejected: SalesResult['rejected'] = [];
      let stopped = false;
      // Las ventas de cada turno se envían justo antes de cerrarlo (el cierre va siempre después de ellas).
      const result = await this.shift.sync(async shift => {
        const sent = await this.sendSales(sale => sale.shiftId === shift.clientId);
        rejected.push(...sent.rejected);
        if (sent.stopped) {
          throw sent.error ?? new ApiError('NETWORK');
        }
      });
      if (result.notice) {
        this.toast.presentToastWarning(result.notice);
      }
      if (result.conflict) {
        this.toast.presentToastError(result.conflict);
        return;
      }
      if (result.stopped) {
        this.reportStop(result.stopped);
        return;
      }
      if (result.ok) {
        // el resto: las ventas del turno que sigue abierto (su apertura ya quedó registrada arriba)
        const sent = await this.sendSales(sale => this.shift.isOwnShift(sale.shiftId));
        rejected.push(...sent.rejected);
        stopped = sent.stopped;
        if (sent.error) {
          this.reportStop(sent.error);
        }
      }

      if (rejected.length > 0) {
        this.toast.presentToastWarning(
          `${rejected.length} venta(s) no se pudieron enviar: ${rejected[0].reason}. Siguen pendientes.`);
      } else if (result.ok && !stopped) {
        this.toast.presentToastOk('Datos sincronizados con la nube');
      }
    } finally {
      this.syncing.set(false);
    }
  }

  /**
   * Baja los datos de impresión de la estación (encabezado, resoluciones y bono) y los guarda para imprimir sin conexión.
   * Si no se puede, se sigue con lo que ya estaba guardado. Nunca lanza.
   */
  private async refreshPrintProfile(organizationId: string): Promise<void> {
    try {
      this.printProfile.save(organizationId, await this.printProfileApi.get(organizationId));
    } catch (error) {
      console.warn('[Sync] no se pudieron bajar los datos de impresión', error);
    }
  }

  /** Deja dicho por qué se cortó el envío: antes se reintentaba en silencio y el islero no sabía qué pasaba. */
  private reportStop(error: ApiError): void {
    const message = error.code === 'UNAUTHORIZED'
      ? 'Tu sesión venció y no se puede enviar nada. Cierra sesión e inicia de nuevo: lo guardado se envía al entrar.'
      : error.message;
    this.stopReason.set({ code: error.code, message });
    this.toast.presentToastWarning(message);
  }

  /**
   * Envía las ventas pendientes (de combustible y de canastilla) que cumplan el filtro, de la más antigua a la más nueva. Una venta que
   * el servidor rechaza queda pendiente con su motivo y se sigue con las demás; si no hay conexión se corta.
   */
  private async sendSales(filter: (sale: Sale) => boolean): Promise<SalesResult> {
    const organizationId = this.auth.session()?.organizationId;
    const result: SalesResult = { stopped: false, rejected: [] };
    if (!organizationId) {
      return result;
    }
    const pending = this.sales.sales()
      .filter(sale => sale.status === 'done' && !sale.synced && filter(sale))
      .sort((a, b) => a.at - b.at);

    for (let sale of pending) {
      // Una venta puede conservar el id local de un cliente que ya se subió: se pasa al del servidor.
      if (usesLocalClient(sale)) {
        const server = await this.clients.serverClientFor(sale.client!);
        if (!server) {
          continue; // su cliente aún no está en el servidor: espera a que se suba (los clientes van antes que las ventas)
        }
        this.sales.replaceClientId(sale.client!.id!, server);
        sale = { ...sale, client: server };
      }
      const body = saleBody(sale);
      if (!body) {
        const reason = sale.type === 'basket'
          ? 'a la venta le faltan datos del servidor (productos o isla de ejemplo)'
          : 'a la venta le faltan datos del servidor (se hizo en una isla de ejemplo)';
        this.sales.setSyncError(sale.id, reason);
        result.rejected.push({ sale, reason });
        continue;
      }
      try {
        const invoice = await this.post(organizationId, sale);
        this.sales.markSynced(sale.id, invoice);
      } catch (error) {
        const apiError = toApiError(error, 'No fue posible enviar la venta.');
        if (isTransientError(apiError)) {
          result.stopped = true;
          result.error = apiError;
          break;
        }
        this.sales.setSyncError(sale.id, apiError.message);
        result.rejected.push({ sale, reason: apiError.message });
      }
    }
    return result;
  }
}

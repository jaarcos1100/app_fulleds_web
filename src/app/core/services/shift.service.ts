import { Injectable, computed, inject, signal } from '@angular/core';
import { ApiError, isShiftConflict, isTransientError as isTransient, toApiError } from '../api/api-error';
import { RawShift, ShiftApiService, ShiftCloseResult } from '../api/shift-api.service';
import { HoseReading, Island, Shift } from '../models';
import { OUTBOX_STORE } from '../db/outbox-store';
import { uuid } from '../utils/crypto';
import { listChanges } from '../utils/list-changes';
import { volumesOf } from '../utils/hose-readings';
import { AuthService } from './auth.service';
import { DevicePrinterService } from './device-printer.service';
import { NetworkService } from './network.service';

/** Lo que se le dice al islero cuando intenta abrir un turno nuevo y no hay conexión con el servidor. */
export const OPEN_NEEDS_CONNECTION =
  'Para abrir un turno necesitas conexión a internet. Sin conexión solo puedes continuar un turno que ya esté abierto.';

/** Resultado de enviar los turnos pendientes. `conflict` trae el motivo cuando el servidor rechazó una apertura. */
export interface ShiftSyncResult {
  ok: boolean;
  conflict?: string;
  /** Por qué se cortó el envío sin que el servidor rechazara nada (sin conexión, servidor caído, sesión vencida). */
  stopped?: ApiError;
  /** Aviso para el islero: un turno se cerró, pero el servidor encontró lecturas finales inválidas. */
  notice?: string;
}

/**
 * Turno del islero. Se abre al elegir la isla y se cierra al cerrar sesión (no hay otra forma de cerrarlo).
 *
 * Un turno nuevo solo se abre con conexión, como en FullSuit: el servidor es quien decide, y si la isla ya tiene otro
 * turno abierto se rechaza y no se abre. Así dos equipos no pueden quedar con un turno cada uno en la misma isla (uno
 * sin conexión no podría saberlo, y sus ventas no se podrían subir). Sin conexión solo se puede continuar un turno
 * que ya está abierto en este equipo, y vender, cerrar y sincronizar funcionan igual. Los turnos se envían en orden
 * (abrir → ventas → cerrar) y, si el servidor rechaza una apertura, el envío se detiene (solo puede pasar con un
 * turno abierto sin conexión antes de existir esta regla).
 *
 * Los turnos pendientes de un usuario solo se envían con su sesión iniciada (el token es suyo): si cerró sesión sin
 * conexión, el cierre se envía la próxima vez que entre con conexión.
 */
@Injectable({ providedIn: 'root' })
export class ShiftService {
  private api = inject(ShiftApiService);
  private auth = inject(AuthService);
  private network = inject(NetworkService);
  private store = inject(OUTBOX_STORE);
  private printer = inject(DevicePrinterService);

  /** Se guardan en OUTBOX_STORE (en el teléfono, la base SQLite cifrada) y se cargan al arrancar con `init()`. */
  private readonly shifts = signal<Shift[]>([]);

  /** Carga los turnos guardados en el equipo. Se llama al arrancar la app (ver app.module). Nunca lanza. */
  async init(): Promise<void> {
    try {
      this.shifts.set(await this.store.loadShifts());
    } catch (error) {
      console.warn('[Shift] no se pudieron cargar los turnos guardados en el equipo', error);
    }
  }

  /** Turno abierto del usuario con sesión iniciada. */
  readonly current = computed(() => {
    const email = this.auth.session()?.email;
    return this.shifts().filter(s => s.email === email && !s.closedAt).at(-1);
  });

  /** Turnos del usuario que aún faltan por abrir o cerrar en el servidor. */
  readonly pendingShifts = computed(() => {
    const email = this.auth.session()?.email;
    return this.shifts().filter(s => s.email === email && s.islandKey && (!s.serverId || s.closedAt));
  });

  readonly pendingCount = computed(() => this.pendingShifts().length);

  /** Turno abierto del usuario en esa isla, si lo hay (por ejemplo, uno que no se pudo registrar y se retoma). */
  openFor(island: Island): Shift | undefined {
    const email = this.auth.session()?.email;
    return this.shifts().find(s => s.email === email && s.islandId === island.id && !s.closedAt);
  }

  /**
   * La venta no es de un turno de otro usuario de este equipo (con su token se rechazaría). Un turno que ya no está en
   * el equipo (ya cerrado y enviado) no se descarta: el servidor valida que el turno sea del usuario y la liga a él
   * aunque esté cerrado (hasta 72 horas). Las ventas sin turno anotado se siguen enviando.
   */
  isOwnShift(shiftId?: string): boolean {
    const shift = shiftId ? this.shifts().find(s => s.clientId === shiftId) : undefined;
    return !shift || shift.email === this.auth.session()?.email;
  }

  /** Abrir un turno nuevo en esa isla necesita conexión (continuar uno ya abierto en este equipo, no). */
  needsConnection(island: Island): boolean {
    return Boolean(island.key) && !this.openFor(island) && !this.network.online();
  }

  /**
   * Abre el turno en la isla, con la lectura inicial de cada manguera si se tomó. Un turno nuevo se registra en el
   * servidor en ese momento: sin conexión lanza un ApiError `NETWORK` y no se abre nada. Si ya hay un turno abierto en
   * este equipo para la isla, se continúa ese mismo. Devuelve `true` si el turno está registrado en el servidor.
   * Lanza un ApiError si el servidor rechaza la apertura (la isla está ocupada, etc.).
   */
  async open(island: Island, readings?: HoseReading[]): Promise<boolean> {
    const session = this.auth.session();
    if (!session?.organizationId) {
      throw new ApiError('NO_ORGANIZATION');
    }
    const email = session.email;
    // Si ya hay un turno abierto del usuario en esta isla (no se pudo registrar antes), se sigue con ese mismo.
    let shift = this.shifts().find(s => s.email === email && s.islandId === island.id && !s.closedAt);
    const isNew = !shift;
    shift ??= {
      clientId: uuid(),
      email,
      organizationId: session.organizationId,
      islandId: island.id,
      islandKey: island.key,
      islandName: island.name,
      openedAt: Date.now(),
      ...(readings?.length ? { readings } : {})
    };

    let registered = Boolean(shift.serverId) || !shift.islandKey;
    if (!registered && !this.network.online() && isNew) {
      throw new ApiError('NETWORK', OPEN_NEEDS_CONNECTION);
    }
    if (!registered && this.network.online()) {
      try {
        const raw = await this.openOnServer(shift);
        shift = { ...shift, serverId: raw._id };
        registered = true;
      } catch (error) {
        const apiError = toApiError(error, 'No fue posible abrir el turno.');
        if (!isTransient(apiError) || apiError.code === 'UNAUTHORIZED' || isNew) {
          // un turno nuevo que no se pudo registrar no se abre; solo se sigue con uno que ya existía en el equipo
          throw apiError.code === 'NETWORK' ? new ApiError('NETWORK', OPEN_NEEDS_CONNECTION) : apiError;
        }
      }
    }

    const saved = shift;
    this.update(list => isNew ? [...list, saved] : list.map(s => s.clientId === saved.clientId ? saved : s));
    return registered;
  }

  /**
   * Cierra el turno actual en el dispositivo, con la lectura final de cada manguera (id de la manguera → galones) si se
   * tomó. Se envía al servidor con `sync()` (después de sus ventas).
   */
  closeCurrent(finals: Record<number, number> = {}): void {
    const shift = this.current();
    if (!shift) {
      return;
    }
    const readings = shift.readings?.map(reading => {
      const final = finals[reading.hoseId];
      return final === undefined ? reading : { ...reading, final };
    });
    if (!shift.islandKey) {
      // turno de una isla de ejemplo: nunca existió en el servidor
      this.update(list => list.filter(s => s.clientId !== shift.clientId));
      return;
    }
    this.update(list => list.map(s =>
      s.clientId === shift.clientId ? { ...s, closedAt: Date.now(), ...(readings ? { readings } : {}) } : s));
  }

  /**
   * Envía al servidor los turnos pendientes del usuario, de uno en uno y en orden. Antes de cerrar cada turno
   * se llama a `beforeClose` para que se envíen sus ventas (el cierre va siempre después de ellas).
   * Se detiene en el primer turno que el servidor rechaza. No lanza.
   */
  async sync(beforeClose: (shift: Shift) => Promise<void> = async () => undefined): Promise<ShiftSyncResult> {
    const email = this.auth.session()?.email;
    if (!email || !this.network.online()) {
      return { ok: true };
    }
    const queue = this.shifts().filter(s => s.email === email && s.islandKey).sort((a, b) => a.openedAt - b.openedAt);
    const notices: string[] = [];
    for (const original of queue) {
      let shift = original;
      if (!shift.serverId) {
        try {
          const raw = await this.openOnServer(shift);
          shift = { ...shift, serverId: raw._id };
          this.replace(shift);
        } catch (error) {
          const apiError = toApiError(error, 'No fue posible abrir el turno.');
          if (isTransient(apiError)) {
            return { ok: false, stopped: apiError };
          }
          // El servidor rechazó la apertura (otro turno en la isla, isla desactivada...): se detiene todo el envío.
          return { ok: false, conflict: `No se pudo registrar el turno de ${shift.islandName}: ${apiError.message}` };
        }
      }
      if (!shift.closedAt) {
        continue;
      }
      try {
        await beforeClose(shift);
      } catch (error) {
        // las ventas del turno no se pudieron enviar: el turno no se cierra antes que ellas
        console.warn('[Shift] no se pudieron enviar las ventas del turno', error);
        return { ok: false, ...(error instanceof ApiError ? { stopped: error } : {}) };
      }
      try {
        const { warning, ticket } = await this.closeOnServer(shift);
        if (warning) {
          // Como en Lite, el turno quedó cerrado aunque alguna lectura no fuera válida: se avisa y no se reintenta.
          notices.push(`El turno de ${shift.islandName} se cerró, pero alguna lectura final no es válida. Avisa al administrador.`);
        }
        const printNotice = await this.printClosure(shift, ticket);
        if (printNotice) {
          notices.push(printNotice);
        }
      } catch (error) {
        const apiError = toApiError(error);
        if (isTransient(apiError)) {
          return { ok: false, stopped: apiError };
        }
        // Ya estaba cerrado (o no existe) en el servidor, por ejemplo cerrado por un administrador: no hay nada que cerrar.
        if (apiError.code !== 'SHIFT_ALREADY_CLOSED' && apiError.code !== 'SHIFT_NOT_FOUND') {
          // Cualquier otro rechazo no pierde el turno: queda pendiente con su motivo y se detiene el envío.
          this.replace({ ...shift, syncError: apiError.message });
          return { ok: false, conflict: `No se pudo cerrar el turno de ${shift.islandName}: ${apiError.message}` };
        }
        console.warn('[Shift] el servidor ya no tiene el turno abierto; se descarta', apiError.message);
      }
      this.update(list => list.filter(s => s.clientId !== shift.clientId));
    }
    return { ok: true, ...(notices.length > 0 ? { notice: notices.join(' ') } : {}) };
  }

  /** Las lecturas solo viajan si se tomaron: sin ellas la llamada es la de siempre. */
  private openOnServer(shift: Shift): Promise<RawShift> {
    const hoses = volumesOf(shift.readings, 'initial');
    return hoses.length > 0
      ? this.api.open(shift.organizationId, shift.islandKey!, shift.clientId, hoses)
      : this.api.open(shift.organizationId, shift.islandKey!, shift.clientId);
  }

  /**
   * Con impresora (la del datáfono o una Bluetooth), imprime el ticket de cierre que entregó el servidor (como la app
   * original al cerrar el turno). El turno ya quedó cerrado: si no se puede imprimir solo se avisa. Devuelve el aviso, si
   * lo hay.
   */
  private async printClosure(shift: Shift, ticket: unknown): Promise<string | undefined> {
    if (!this.printer.hasPrinter()) {
      return undefined;
    }
    if (!ticket) {
      return `El turno de ${shift.islandName} se cerró, pero el servidor no entregó el ticket de cierre para imprimir.`;
    }
    const result = await this.printer.printShiftClosure(ticket);
    return result.status === 'failed'
      ? `El turno de ${shift.islandName} se cerró, pero no se pudo imprimir el ticket de cierre. ${result.message}`
      : undefined;
  }

  private closeOnServer(shift: Shift): Promise<ShiftCloseResult> {
    const hoses = volumesOf(shift.readings, 'final');
    return hoses.length > 0
      ? this.api.close(shift.organizationId, shift.serverId!, hoses)
      : this.api.close(shift.organizationId, shift.serverId!);
  }

  private replace(shift: Shift): void {
    this.update(list => list.map(s => s.clientId === shift.clientId ? shift : s));
  }

  /** Cambia la lista y guarda en el equipo solo los turnos nuevos o modificados, y borra los que se quitaron. */
  private update(change: (list: Shift[]) => Shift[]): void {
    const before = this.shifts();
    this.shifts.update(change);
    const { changed, removed } = listChanges(before, this.shifts(), shift => shift.clientId);
    this.store.saveShifts(changed, removed)
      .catch(error => console.warn('[Shift] no se pudieron guardar los turnos en el equipo', error));
  }
}

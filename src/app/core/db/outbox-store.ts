import { InjectionToken, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Sale, Shift } from '../models';
import { LocalOutboxStore } from './local-outbox-store';
import { SqliteOutboxStore } from './sqlite-outbox-store';

/** Las ventas guardadas y qué manguera tiene una venta abierta (id de la manguera → id de la venta). */
export interface SavedSales {
  sales: Sale[];
  openByHose: Record<number, string>;
}

/**
 * Dónde se guardan las ventas y los turnos del equipo: lo que falta por enviar al servidor (sin conexión pueden ser
 * horas de ventas) y el histórico. Si se pierde, se pierden ventas, por eso en el teléfono va en la base cifrada.
 */
export interface OutboxStore {
  /** Las ventas guardadas, en el orden en que se crearon. */
  loadSales(): Promise<SavedSales>;
  /** Los turnos guardados, en el orden en que se abrieron. */
  loadShifts(): Promise<Shift[]>;
  /** Guarda (agrega o reemplaza) esas ventas; las demás quedan como estaban. */
  saveSales(sales: Sale[]): Promise<void>;
  saveOpenByHose(openByHose: Record<number, string>): Promise<void>;
  /** Guarda (agrega o reemplaza) esos turnos y borra los de `removedIds` (ya cerrados y enviados). */
  saveShifts(shifts: Shift[], removedIds: string[]): Promise<void>;
}

/** En el teléfono: SQLite cifrada. En el navegador (solo desarrollo y pruebas): localStorage, SIN cifrar. */
export const OUTBOX_STORE = new InjectionToken<OutboxStore>('OUTBOX_STORE', {
  providedIn: 'root',
  factory: () => (Capacitor.isNativePlatform() ? inject(SqliteOutboxStore) : inject(LocalOutboxStore))
});

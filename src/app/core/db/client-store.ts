import { InjectionToken, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Client, ClientDraft, Department, LocationCatalog, PendingClient } from '../models';
import { LocalClientStore } from './local-client-store';
import { SqliteClientStore } from './sqlite-client-store';

/** Hasta dónde llegó la sincronización de clientes. */
export interface ClientSyncState {
  /** Cuándo se hizo la primera descarga completa, o null si nunca. */
  fetchedAt: number | null;
  /** Última versión del historial de cambios del servidor que ya se aplicó (0 si ninguna). */
  version: number;
}

/**
 * Dónde se guardan los clientes (los descargados y los creados en este equipo), sus altas pendientes y los
 * departamentos y municipios, para trabajar sin conexión.
 */
export interface ClientStore {
  syncState(organizationId: string): Promise<ClientSyncState>;

  /**
   * Guarda clientes descargados (los que ya estaban se reemplazan por id) y anota hasta qué versión se aplicó.
   * Con `replace` se borran antes los demás clientes del servidor (descarga completa); los pendientes se conservan.
   */
  saveDownloaded(organizationId: string, clients: Client[], state: { version: number; fetchedAt: number }, replace: boolean): Promise<void>;

  /** Clientes cuyo NIT o nombre contienen el texto (sin importar mayúsculas ni tildes), por nombre. */
  search(organizationId: string, query: string, limit: number): Promise<Client[]>;

  /** Cliente ya subido al servidor con ese documento. Los pendientes no cuentan. */
  findByNit(organizationId: string, nit: string): Promise<Client | null>;

  /** Guarda un cliente nuevo en el equipo (con id propio) para subirlo después. Devuelve el cliente, ya buscable. */
  addPending(organizationId: string, draft: ClientDraft): Promise<Client>;

  /** Clientes creados en el equipo y sin subir, del más antiguo al más nuevo. */
  listPending(organizationId: string): Promise<PendingClient[]>;

  /** El cliente ya está en el servidor con otro id: reemplaza al del equipo y quita el pendiente. */
  resolvePending(organizationId: string, localId: string, server: Client): Promise<void>;

  /** Anota por qué el servidor rechazó el cliente pendiente (se mantiene para reintentar o corregir). */
  setPendingError(localId: string, message: string): Promise<void>;

  /** Clientes que se sabe que tienen esa placa, por nombre. */
  plateClients(organizationId: string, plaque: string): Promise<Client[]>;

  /** Reemplaza los clientes de la placa por los que dice el servidor (y guarda a esos clientes si no estaban). */
  savePlateClients(organizationId: string, plaque: string, clients: Client[]): Promise<void>;

  /** Agrega un cliente a la placa (lo que el servidor hace al vender con una placa y un cliente). */
  linkPlate(organizationId: string, plaque: string, clientId: string): Promise<void>;

  loadLocations(organizationId: string): Promise<LocationCatalog | null>;
  saveLocations(organizationId: string, departments: Department[], fetchedAt: number): Promise<void>;

  /** Correo de la organización (el "correo por defecto" de un cliente nuevo), si ya se descargó. */
  loadOrganizationEmail(organizationId: string): Promise<string | null>;
  saveOrganizationEmail(organizationId: string, email: string): Promise<void>;
}

/** En el teléfono: SQLite cifrada. En el navegador (solo desarrollo y pruebas): localStorage, SIN cifrar. */
export const CLIENT_STORE = new InjectionToken<ClientStore>('CLIENT_STORE', {
  providedIn: 'root',
  factory: () => (Capacitor.isNativePlatform() ? inject(SqliteClientStore) : inject(LocalClientStore))
});

import { Injectable, inject, signal } from '@angular/core';
import { ApiError, isTransientError, toApiError } from '../api/api-error';
import { ClientApiService, mapClient } from '../api/client-api.service';
import { LocationApiService } from '../api/location-api.service';
import { MigrationApiService, RawMigration } from '../api/migration-api.service';
import { OrganizationApiService } from '../api/organization-api.service';
import { VehicleApiService } from '../api/vehicle-api.service';
import { CLIENT_STORE } from '../db/client-store';
import { Client, ClientDraft, Department, PendingClient } from '../models';
import { isFinalConsumer } from '../utils/sale-types';
import { clientName } from '../utils/text';
import { AuthService } from './auth.service';
import { CatalogService } from './catalog.service';
import { NetworkService } from './network.service';
import { SalesService } from './sales.service';

const PAGE_SIZE = 500;
/** Cambios del historial que se piden por página. */
const CHANGES_PAGE_SIZE = 100;
/** Por si el backend nunca dejara de devolver páginas. */
const MAX_PAGES = 200;
/** Los departamentos y municipios casi no cambian: se vuelven a descargar si lo guardado tiene más de este tiempo. */
const LOCATIONS_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface ClientSyncResult {
  /** Clientes nuevos o modificados que llegaron del servidor. */
  downloaded: number;
  /** Clientes creados en este equipo que ya están en el servidor. */
  uploaded: number;
}

/**
 * Clientes de la organización. Funciona como FullSuit offline:
 *  - Primera vez: se descargan todos y se anota la versión del historial de cambios del servidor. Después solo se
 *    piden los cambios posteriores a esa versión (clientes nuevos o editados), no la lista completa.
 *  - Los clientes creados en el equipo (con o sin conexión) quedan pendientes y se suben en la sincronización, antes
 *    que las ventas. Si el documento ya existe en el servidor se usa ese cliente, y las ventas pendientes que usaban
 *    el cliente del equipo pasan a usar el del servidor.
 * La búsqueda es siempre local, así que funciona igual con o sin conexión.
 */
@Injectable({ providedIn: 'root' })
export class ClientService {
  private api = inject(ClientApiService);
  private migrations = inject(MigrationApiService);
  private locationApi = inject(LocationApiService);
  private vehicleApi = inject(VehicleApiService);
  private organizationApi = inject(OrganizationApiService);
  private store = inject(CLIENT_STORE);
  private auth = inject(AuthService);
  private network = inject(NetworkService);
  private catalog = inject(CatalogService);
  private sales = inject(SalesService);

  readonly syncing = signal(false);
  /** Clientes creados en el equipo que todavía no están en el servidor. */
  readonly pendingCount = signal(0);
  /** De ellos, los que el servidor rechazó, con el motivo. */
  readonly rejected = signal<{ name: string; error: string }[]>([]);
  /** Todos los clientes sin subir (también los rechazados), para mostrarlos en el panel de sincronización. */
  readonly pendingList = signal<{ localId: string; name: string; nit: string; error?: string }[]>([]);

  private running?: Promise<ClientSyncResult>;

  /**
   * El cliente con el que se puede enviar una venta. Uno creado en el equipo tiene un id local hasta que se sube; una
   * venta que lo eligió antes de que se subiera (o después, con el id local aún en la pantalla) conserva ese id, así
   * que se busca el cliente del servidor con su mismo documento. Devuelve undefined si todavía no se ha subido.
   */
  async serverClientFor(client: Client): Promise<Client | undefined> {
    if (!client.id && isFinalConsumer(client)) {
      // el de ejemplo no trae id: el servidor lo exige en la factura electrónica (en POS pone el suyo)
      return await this.serverFinalConsumer() ?? client;
    }
    if (!client.id?.startsWith('local-')) {
      return client;
    }
    const organizationId = this.organizationId();
    if (!organizationId) {
      return undefined;
    }
    try {
      if ((await this.store.listPending(organizationId)).some(p => p.localId === client.id)) {
        return undefined; // aún está en el equipo, sin subir
      }
      const server = await this.store.findByNit(organizationId, client.nit);
      return server && !server.id?.startsWith('local-') ? server : undefined;
    } catch (error) {
      console.warn('[Clients] no se pudo buscar el cliente del servidor', error);
      return undefined;
    }
  }

  /**
   * El consumidor final (cliente varios) es el del servidor: el que ya se descargó y, si no está en el equipo y hay conexión,
   * el que se pide por su documento. Solo mientras no se conozca se usa el del catálogo, para poder vender en POS (el
   * servidor pone el suyo); la factura electrónica sí necesita el del servidor. Nunca lanza.
   */
  async finalConsumer(): Promise<Client> {
    return await this.serverFinalConsumer() ?? this.catalog.defaultClient();
  }

  private async serverFinalConsumer(): Promise<Client | undefined> {
    const organizationId = this.organizationId();
    if (!organizationId) {
      return undefined;
    }
    const nit = this.catalog.defaultClient().nit;
    try {
      const saved = await this.store.findByNit(organizationId, nit);
      if (saved || !this.network.online()) {
        return saved ?? undefined;
      }
      const page = await this.api.list(organizationId, 0, 5, `^${nit}$`);
      return page.clients.map(mapClient).find(found => found?.nit === nit) ?? undefined;
    } catch (error) {
      console.warn('[Clients] no se pudo buscar el consumidor final del servidor', error);
      return undefined;
    }
  }

  /**
   * Baja lo nuevo del servidor y sube lo creado en el equipo. Si ya hay una sincronización en curso devuelve esa
   * misma (así quien necesite los clientes al día antes de enviar ventas siempre espera a que termine). Nunca lanza.
   */
  sync(): Promise<ClientSyncResult> {
    this.running ??= this.run().finally(() => (this.running = undefined));
    return this.running;
  }

  /**
   * Clientes que coinciden con el texto (NIT o nombre), por orden alfabético. Con el texto vacío trae los primeros.
   * El consumidor final va siempre de primero si coincide. Nunca lanza.
   */
  async search(query: string, limit = 30): Promise<Client[]> {
    const organizationId = this.organizationId();
    let found: Client[] = [];
    if (organizationId) {
      try {
        found = await this.store.search(organizationId, query, limit);
      } catch (error) {
        console.warn('[Clients] no se pudo buscar en los clientes guardados', error);
      }
    }
    const placeholder = this.catalog.defaultClient();
    // si el consumidor final del servidor ya está en el equipo, es ese el que se ofrece
    const consumer = found.find(client => client.nit === placeholder.nit) ?? placeholder;
    const text = query.trim().toLowerCase();
    const matchesConsumer = !text || `${consumer.nit} ${consumer.name}`.toLowerCase().includes(text);
    const rest = found.filter(client => client.nit !== consumer.nit);
    return matchesConsumer ? [consumer, ...rest] : rest;
  }

  /** Clientes que el equipo ya conoce de la placa, al instante (sin consultar al servidor). Nunca lanza. */
  async cachedClientsForPlate(plaque: string): Promise<Client[]> {
    const organizationId = this.organizationId();
    const plate = plaque.trim().toUpperCase();
    if (!organizationId || !plate) {
      return [];
    }
    try {
      return await this.store.plateClients(organizationId, plate);
    } catch (error) {
      console.warn('[Clients] no se pudieron leer los clientes de la placa', error);
      return [];
    }
  }

  /**
   * Clientes de una placa (una placa puede tener varios), por nombre. Con conexión se consulta el servidor y se guarda
   * en el equipo; sin conexión (o si el servidor no responde) se usan los que ya se sabían. Los clientes que la venta
   * pendiente de enviar ya relacionó con la placa se mantienen aunque el servidor aún no los conozca. Nunca lanza.
   */
  async clientsForPlate(plaque: string): Promise<Client[]> {
    const organizationId = this.organizationId();
    const plate = plaque.trim().toUpperCase();
    if (!organizationId || !plate) {
      return [];
    }
    try {
      if (this.network.online()) {
        try {
          const fromServer = await this.vehicleApi.clientsOfPlate(organizationId, plate);
          const unsent = this.sales.sales()
            .filter(sale => sale.status === 'done' && !sale.synced && sale.plaque.toUpperCase() === plate && sale.client?.id)
            .map(sale => sale.client!);
          const local = (await this.store.plateClients(organizationId, plate)).filter(client => client.pending);
          const merged = new Map([...fromServer, ...local, ...unsent].map(client => [client.id, client]));
          await this.store.savePlateClients(organizationId, plate, [...merged.values()]);
        } catch (error) {
          console.warn('[Clients] no se pudo consultar la placa en el servidor', error);
        }
      }
      return await this.store.plateClients(organizationId, plate);
    } catch (error) {
      console.warn('[Clients] no se pudieron leer los clientes de la placa', error);
      return [];
    }
  }

  /** Deja anotado en el equipo que el cliente tiene esa placa (el servidor lo hace al recibir la venta). Nunca lanza. */
  async rememberPlate(plaque: string, client: Client): Promise<void> {
    const organizationId = this.organizationId();
    const plate = plaque.trim().toUpperCase();
    if (!organizationId || !plate || !client.id) {
      return;
    }
    try {
      await this.store.linkPlate(organizationId, plate, client.id);
    } catch (error) {
      console.warn('[Clients] no se pudo anotar la placa del cliente', error);
    }
  }

  /**
   * Crea un cliente en el equipo (funciona sin conexión) y, si hay conexión, lo sube de una vez. Lanza un ApiError
   * `CLIENT_DUPLICATE` si ya hay un cliente con ese documento, ya sea del servidor o creado en el equipo.
   */
  async create(draft: ClientDraft): Promise<Client> {
    const organizationId = this.organizationId();
    if (!organizationId) {
      throw new ApiError('NO_ORGANIZATION');
    }
    const nit = draft.nit.trim();
    const pending = await this.store.listPending(organizationId);
    if (await this.store.findByNit(organizationId, nit) || pending.some(p => p.draft.nit === nit)) {
      throw new ApiError('CLIENT_DUPLICATE');
    }
    const client = await this.store.addPending(organizationId, { ...draft, nit });
    await this.refreshPending(organizationId);
    if (this.network.online()) {
      void this.sync();
    }
    return client;
  }

  /** Departamentos con sus municipios (los guardados en el equipo; vacío si aún no se descargaron). */
  async departments(): Promise<Department[]> {
    const organizationId = this.organizationId();
    if (!organizationId) {
      return [];
    }
    try {
      return (await this.store.loadLocations(organizationId))?.departments ?? [];
    } catch (error) {
      console.warn('[Clients] no se pudieron leer los departamentos guardados', error);
      return [];
    }
  }

  /** Correo de la organización, para el "correo por defecto" de un cliente nuevo (vacío si aún no se descargó). */
  async organizationEmail(): Promise<string> {
    const organizationId = this.organizationId();
    if (!organizationId) {
      return '';
    }
    try {
      const saved = await this.store.loadOrganizationEmail(organizationId);
      if (saved || !this.network.online()) {
        return saved ?? '';
      }
      // aún no se había descargado (por ejemplo, la última sincronización fue antes de existir este dato)
      await this.refreshOrganizationEmail(organizationId);
      return (await this.store.loadOrganizationEmail(organizationId)) ?? '';
    } catch (error) {
      console.warn('[Clients] no se pudo leer el correo de la organización', error);
      return '';
    }
  }

  private organizationId(): string | undefined {
    return this.auth.session()?.organizationId;
  }

  private async run(): Promise<ClientSyncResult> {
    const result: ClientSyncResult = { downloaded: 0, uploaded: 0 };
    const organizationId = this.organizationId();
    if (!organizationId) {
      return result;
    }
    try {
      await this.refreshPending(organizationId);
      if (!this.network.online()) {
        return result;
      }
      this.syncing.set(true);
      try {
        result.downloaded = await this.pull(organizationId);
      } catch (error) {
        // sin la bajada no se sigue con la subida: antes hay que conocer los clientes que ya existen
        console.warn('[Clients] no se pudieron bajar los clientes', error);
        return result;
      }
      result.uploaded = await this.push(organizationId);
      await this.refreshLocations(organizationId);
      await this.refreshOrganizationEmail(organizationId);
    } catch (error) {
      console.warn('[Clients] error al sincronizar los clientes', error);
    } finally {
      this.syncing.set(false);
    }
    return result;
  }

  /** Baja los clientes: todos la primera vez, y después solo los cambios del historial. Devuelve cuántos llegaron. */
  private async pull(organizationId: string): Promise<number> {
    const state = await this.store.syncState(organizationId);
    // La versión se pide ANTES de descargar: un cambio que llegue mientras tanto se aplica en la próxima.
    const serverVersion = await this.migrations.lastVersion(organizationId);

    if (state.fetchedAt === null || serverVersion < state.version) {
      const clients = await this.downloadAll(organizationId);
      await this.store.saveDownloaded(organizationId, clients, { version: serverVersion, fetchedAt: Date.now() }, true);
      return clients.length;
    }
    if (serverVersion === state.version) {
      return 0;
    }

    const migrations = await this.downloadChanges(organizationId, state.version);
    const changed = new Map<string, Client>();
    let version = serverVersion;
    for (const migration of migrations) {
      version = Math.max(version, migration.version);
      for (const change of migration.changes ?? []) {
        // los cambios de otras cosas (productos, ítems...) no interesan; un cliente borrado llega sin documento
        const client = change.entity === 'client' && change.id ? mapClient(change.id) : null;
        if (client) {
          changed.set(client.id!, client);
        }
      }
    }
    await this.store.saveDownloaded(organizationId, [...changed.values()], { version, fetchedAt: Date.now() }, false);
    return changed.size;
  }

  /** Sube los clientes creados en el equipo, del más antiguo al más nuevo. Devuelve cuántos quedaron en el servidor. */
  private async push(organizationId: string): Promise<number> {
    let uploaded = 0;
    for (const pending of await this.store.listPending(organizationId)) {
      try {
        // Si el documento ya está en el servidor (lo creó otra persona) se usa ese cliente, sin crear otro. Y si se
        // creó justo después de la última bajada, el servidor devuelve el que ya existía en vez de duplicarlo.
        const server = await this.store.findByNit(organizationId, pending.draft.nit)
          ?? await this.api.create(organizationId, pending.draft);
        await this.store.resolvePending(organizationId, pending.localId, server);
        this.sales.replaceClientId(pending.localId, server);
        uploaded++;
      } catch (error) {
        const apiError = toApiError(error, 'No fue posible crear el cliente.');
        if (isTransientError(apiError)) {
          break; // sin servidor: se reintenta en la próxima sincronización
        }
        // El servidor rechazó este cliente: se anota el motivo y se sigue con los demás.
        await this.store.setPendingError(pending.localId, apiError.message);
      }
    }
    await this.refreshPending(organizationId);
    return uploaded;
  }

  private async refreshPending(organizationId: string): Promise<void> {
    const pending = await this.store.listPending(organizationId);
    this.pendingCount.set(pending.length);
    this.rejected.set(pending.filter(p => p.error).map(p => this.toRejected(p)));
    this.pendingList.set(pending.map(p => ({
      localId: p.localId,
      name: clientName(p.draft.names, p.draft.last_name) || p.draft.nit,
      nit: p.draft.nit,
      ...(p.error ? { error: p.error } : {})
    })));
  }

  private toRejected(pending: PendingClient): { name: string; error: string } {
    return { name: clientName(pending.draft.names, pending.draft.last_name) || pending.draft.nit, error: pending.error! };
  }

  private async refreshLocations(organizationId: string): Promise<void> {
    try {
      const saved = await this.store.loadLocations(organizationId);
      if (!saved || Date.now() - saved.fetchedAt > LOCATIONS_MAX_AGE_MS) {
        await this.store.saveLocations(organizationId, await this.locationApi.departments(), Date.now());
      }
    } catch (error) {
      console.warn('[Clients] no se pudieron actualizar los departamentos', error);
    }
  }

  private async refreshOrganizationEmail(organizationId: string): Promise<void> {
    try {
      const email = await this.organizationApi.email(organizationId);
      if (email) {
        await this.store.saveOrganizationEmail(organizationId, email);
      }
    } catch (error) {
      console.warn('[Clients] no se pudo actualizar el correo de la organización', error);
    }
  }

  private async downloadAll(organizationId: string): Promise<Client[]> {
    const byId = new Map<string, Client>();
    for (let page = 0; page < MAX_PAGES; page++) {
      const result = await this.api.list(organizationId, page, PAGE_SIZE);
      for (const raw of result.clients) {
        const client = mapClient(raw);
        if (client) {
          byId.set(client.id!, client);
        }
      }
      if (result.clients.length < PAGE_SIZE || (page + 1) * PAGE_SIZE >= result.total) {
        break;
      }
    }
    return [...byId.values()];
  }

  /** Todos los cambios posteriores a `version`, del más antiguo al más nuevo. */
  private async downloadChanges(organizationId: string, version: number): Promise<RawMigration[]> {
    const all: RawMigration[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const migrations = await this.migrations.changesAfter(organizationId, version, page, CHANGES_PAGE_SIZE);
      all.push(...migrations);
      if (migrations.length < CHANGES_PAGE_SIZE) {
        break;
      }
    }
    return all.sort((a, b) => a.version - b.version);
  }
}

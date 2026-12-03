import { Injectable, inject } from '@angular/core';
import { Client, ClientDraft, Department, LocationCatalog, PendingClient } from '../models';
import { StorageService } from '../services/storage.service';
import { uuid } from '../utils/crypto';
import { clientName, normalizeSearch } from '../utils/text';
import type { ClientStore, ClientSyncState } from './client-store';

/** Lo guardado de una organización. */
interface Stored {
  /** Clientes del servidor. */
  clients: Client[];
  fetchedAt: number | null;
  version: number;
  pending: PendingClient[];
  locations?: LocationCatalog;
  organizationEmail?: string;
  /** Placa → ids de sus clientes. */
  plates?: Record<string, string[]>;
}

const EMPTY: Stored = { clients: [], fetchedAt: null, version: 0, pending: [] };

/** Almacén para el navegador (desarrollo y pruebas): localStorage, SIN cifrar. En el teléfono se usa SqliteClientStore. */
@Injectable({ providedIn: 'root' })
export class LocalClientStore implements ClientStore {
  private storage = inject(StorageService);

  async syncState(organizationId: string): Promise<ClientSyncState> {
    const { fetchedAt, version } = this.entry(organizationId);
    return { fetchedAt, version };
  }

  async saveDownloaded(organizationId: string, clients: Client[], state: { version: number; fetchedAt: number }, replace: boolean): Promise<void> {
    const entry = this.entry(organizationId);
    const byId = new Map((replace ? [] : entry.clients).map(client => [client.id, client]));
    for (const client of clients.filter(c => c.id)) {
      byId.set(client.id, client);
    }
    this.save(organizationId, {
      ...entry,
      clients: [...byId.values()] as Client[],
      version: state.version,
      fetchedAt: entry.fetchedAt ?? state.fetchedAt
    });
  }

  async search(organizationId: string, query: string, limit: number): Promise<Client[]> {
    const text = normalizeSearch(query);
    const entry = this.entry(organizationId);
    const local = entry.pending.map(p => this.toPendingClient(p));
    return [...entry.clients, ...local]
      .filter(client => normalizeSearch(`${client.nit} ${client.name}`).includes(text))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, limit);
  }

  async findByNit(organizationId: string, nit: string): Promise<Client | null> {
    return this.entry(organizationId).clients.find(client => client.nit === nit) ?? null;
  }

  async addPending(organizationId: string, draft: ClientDraft): Promise<Client> {
    const entry = this.entry(organizationId);
    const pending: PendingClient = { localId: `local-${uuid()}`, draft };
    this.save(organizationId, { ...entry, pending: [...entry.pending, pending] });
    return this.toPendingClient(pending);
  }

  async listPending(organizationId: string): Promise<PendingClient[]> {
    return this.entry(organizationId).pending;
  }

  async plateClients(organizationId: string, plaque: string): Promise<Client[]> {
    const entry = this.entry(organizationId);
    const all = [...entry.clients, ...entry.pending.map(p => this.toPendingClient(p))];
    return (entry.plates?.[plaque] ?? [])
      .map(id => all.find(client => client.id === id))
      .filter((client): client is Client => !!client)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async savePlateClients(organizationId: string, plaque: string, clients: Client[]): Promise<void> {
    const entry = this.entry(organizationId);
    const known = clients.filter(client => client.id);
    const byId = new Map(entry.clients.map(client => [client.id, client]));
    known.forEach(client => byId.set(client.id, client));
    this.save(organizationId, {
      ...entry,
      clients: [...byId.values()] as Client[],
      plates: { ...entry.plates, [plaque]: known.map(client => client.id!) }
    });
  }

  async linkPlate(organizationId: string, plaque: string, clientId: string): Promise<void> {
    const entry = this.entry(organizationId);
    const ids = entry.plates?.[plaque] ?? [];
    if (!ids.includes(clientId)) {
      this.save(organizationId, { ...entry, plates: { ...entry.plates, [plaque]: [...ids, clientId] } });
    }
  }

  async resolvePending(organizationId: string, localId: string, server: Client): Promise<void> {
    const entry = this.entry(organizationId);
    const plates = Object.fromEntries(Object.entries(entry.plates ?? {}).map(([plaque, ids]) =>
      [plaque, [...new Set(ids.map(id => (id === localId ? server.id! : id)))]]));
    this.save(organizationId, {
      ...entry,
      clients: [...entry.clients.filter(client => client.id !== server.id), server],
      pending: entry.pending.filter(p => p.localId !== localId),
      plates
    });
  }

  async setPendingError(localId: string, message: string): Promise<void> {
    const all = this.all();
    for (const [organizationId, entry] of Object.entries(all)) {
      if (entry.pending.some(p => p.localId === localId)) {
        this.save(organizationId, { ...entry, pending: entry.pending.map(p => p.localId === localId ? { ...p, error: message } : p) });
      }
    }
  }

  async loadLocations(organizationId: string): Promise<LocationCatalog | null> {
    return this.entry(organizationId).locations ?? null;
  }

  async saveLocations(organizationId: string, departments: Department[], fetchedAt: number): Promise<void> {
    this.save(organizationId, { ...this.entry(organizationId), locations: { departments, fetchedAt } });
  }

  async loadOrganizationEmail(organizationId: string): Promise<string | null> {
    return this.entry(organizationId).organizationEmail ?? null;
  }

  async saveOrganizationEmail(organizationId: string, email: string): Promise<void> {
    this.save(organizationId, { ...this.entry(organizationId), organizationEmail: email });
  }

  private toPendingClient(pending: PendingClient): Client {
    return { id: pending.localId, nit: pending.draft.nit, name: clientName(pending.draft.names, pending.draft.last_name), pending: true };
  }

  private entry(organizationId: string): Stored {
    const stored = this.all()[organizationId];
    // Datos con otro formato (por ejemplo, de una versión anterior) se ignoran.
    return stored && Array.isArray(stored.clients) && Array.isArray(stored.pending) ? stored : { ...EMPTY };
  }

  private save(organizationId: string, entry: Stored): void {
    this.storage.set('clients', { ...this.all(), [organizationId]: entry });
  }

  private all(): Record<string, Stored> {
    const stored = this.storage.get<Record<string, Stored>>('clients', {});
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  }
}

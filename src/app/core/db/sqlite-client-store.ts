import { Injectable, inject } from '@angular/core';
import { Client, ClientDraft, Department, LocationCatalog, PendingClient } from '../models';
import { uuid } from '../utils/crypto';
import { clientName, normalizeSearch } from '../utils/text';
import type { ClientStore, ClientSyncState } from './client-store';
import { SqliteDatabase } from './sqlite-database.service';

interface ClientRow {
  id: string;
  nit: string;
  name: string;
  pending: number;
}

interface PendingRow {
  local_id: string;
  data: string;
  error: string | null;
}

/** En LIKE, `%` y `_` comodines: se escriben con `\` para buscarlos tal cual. */
const escapeLike = (text: string) => text.replace(/[\\%_]/g, match => `\\${match}`);

const INSERT_CLIENT = 'INSERT OR REPLACE INTO client (id, organization_id, nit, name, search, pending) VALUES (?, ?, ?, ?, ?, ?)';

const clientValues = (organizationId: string, client: Client, pending: boolean) =>
  [client.id, organizationId, client.nit, client.name, normalizeSearch(`${client.nit} ${client.name}`), pending ? 1 : 0];

/** Clientes y altas pendientes, guardados en la base SQLite cifrada del teléfono. */
@Injectable({ providedIn: 'root' })
export class SqliteClientStore implements ClientStore {
  private db = inject(SqliteDatabase);

  async syncState(organizationId: string): Promise<ClientSyncState> {
    const [row] = await this.db.query<{ fetched_at: number; version: number }>(
      'SELECT fetched_at, version FROM client_sync WHERE organization_id = ?', [organizationId]);
    return row ? { fetchedAt: Number(row.fetched_at), version: Number(row.version) } : { fetchedAt: null, version: 0 };
  }

  async saveDownloaded(organizationId: string, clients: Client[], state: { version: number; fetchedAt: number }, replace: boolean): Promise<void> {
    // Una sola transacción: si se interrumpe, queda lo anterior completo, no una descarga a medias.
    await this.db.runBatch([
      ...(replace ? [{ statement: 'DELETE FROM client WHERE organization_id = ? AND pending = 0', values: [organizationId] }] : []),
      ...clients.filter(client => client.id).map(client => ({ statement: INSERT_CLIENT, values: clientValues(organizationId, client, false) })),
      {
        // la fecha de la primera descarga no cambia con las siguientes
        statement: `INSERT INTO client_sync (organization_id, fetched_at, version) VALUES (?, ?, ?)
                    ON CONFLICT(organization_id) DO UPDATE SET version = excluded.version`,
        values: [organizationId, state.fetchedAt, state.version]
      }
    ]);
  }

  async search(organizationId: string, query: string, limit: number): Promise<Client[]> {
    const text = normalizeSearch(query);
    const rows = await this.db.query<ClientRow>(
      `SELECT id, nit, name, pending FROM client WHERE organization_id = ? AND search LIKE ? ESCAPE '\\' ORDER BY name LIMIT ?`,
      [organizationId, `%${escapeLike(text)}%`, limit]);
    return rows.map(row => this.toClient(row));
  }

  async findByNit(organizationId: string, nit: string): Promise<Client | null> {
    const [row] = await this.db.query<ClientRow>(
      'SELECT id, nit, name, pending FROM client WHERE organization_id = ? AND nit = ? AND pending = 0 LIMIT 1', [organizationId, nit]);
    return row ? this.toClient(row) : null;
  }

  async addPending(organizationId: string, draft: ClientDraft): Promise<Client> {
    const client: Client = { id: `local-${uuid()}`, nit: draft.nit, name: clientName(draft.names, draft.last_name), pending: true };
    await this.db.runBatch([
      { statement: INSERT_CLIENT, values: clientValues(organizationId, client, true) },
      {
        statement: 'INSERT INTO client_pending (local_id, organization_id, data, created_at) VALUES (?, ?, ?, ?)',
        values: [client.id, organizationId, JSON.stringify(draft), Date.now()]
      }
    ]);
    return client;
  }

  async listPending(organizationId: string): Promise<PendingClient[]> {
    const rows = await this.db.query<PendingRow>(
      'SELECT local_id, data, error FROM client_pending WHERE organization_id = ? ORDER BY created_at, rowid', [organizationId]);
    const pending: PendingClient[] = [];
    for (const row of rows) {
      try {
        pending.push({ localId: row.local_id, draft: JSON.parse(row.data) as ClientDraft, error: row.error ?? undefined });
      } catch {
        // datos dañados: no se puede subir; se ignora para no frenar a los demás
      }
    }
    return pending;
  }

  async plateClients(organizationId: string, plaque: string): Promise<Client[]> {
    const rows = await this.db.query<ClientRow>(
      `SELECT c.id, c.nit, c.name, c.pending FROM plate_client p JOIN client c ON c.id = p.client_id
       WHERE p.organization_id = ? AND p.plaque = ? ORDER BY c.name`, [organizationId, plaque]);
    return rows.map(row => this.toClient(row));
  }

  async savePlateClients(organizationId: string, plaque: string, clients: Client[]): Promise<void> {
    const known = clients.filter(client => client.id);
    await this.db.runBatch([
      { statement: 'DELETE FROM plate_client WHERE organization_id = ? AND plaque = ?', values: [organizationId, plaque] },
      // para poder mostrarlos (se unen con la tabla de clientes) aunque aún no se hubieran descargado
      ...known.map(client => ({ statement: INSERT_CLIENT, values: clientValues(organizationId, client, false) })),
      ...known.map(client => ({
        statement: 'INSERT OR IGNORE INTO plate_client (organization_id, plaque, client_id) VALUES (?, ?, ?)',
        values: [organizationId, plaque, client.id]
      }))
    ]);
  }

  async linkPlate(organizationId: string, plaque: string, clientId: string): Promise<void> {
    await this.db.run(
      'INSERT OR IGNORE INTO plate_client (organization_id, plaque, client_id) VALUES (?, ?, ?)', [organizationId, plaque, clientId]);
  }

  async resolvePending(organizationId: string, localId: string, server: Client): Promise<void> {
    await this.db.runBatch([
      // las placas del cliente del equipo pasan al del servidor
      { statement: 'UPDATE OR IGNORE plate_client SET client_id = ? WHERE client_id = ?', values: [server.id, localId] },
      { statement: 'DELETE FROM plate_client WHERE client_id = ?', values: [localId] },
      { statement: 'DELETE FROM client WHERE id = ?', values: [localId] },
      { statement: 'DELETE FROM client_pending WHERE local_id = ?', values: [localId] },
      { statement: INSERT_CLIENT, values: clientValues(organizationId, server, false) }
    ]);
  }

  async setPendingError(localId: string, message: string): Promise<void> {
    await this.db.run('UPDATE client_pending SET error = ? WHERE local_id = ?', [message, localId]);
  }

  async loadLocations(organizationId: string): Promise<LocationCatalog | null> {
    const [row] = await this.db.query<{ data: string; fetched_at: number }>(
      'SELECT data, fetched_at FROM location_catalog WHERE organization_id = ?', [organizationId]);
    if (!row) {
      return null;
    }
    try {
      const departments = JSON.parse(row.data) as Department[];
      return Array.isArray(departments) ? { departments, fetchedAt: Number(row.fetched_at) } : null;
    } catch {
      return null; // datos dañados: se vuelven a descargar
    }
  }

  async saveLocations(organizationId: string, departments: Department[], fetchedAt: number): Promise<void> {
    await this.db.run(
      'INSERT OR REPLACE INTO location_catalog (organization_id, data, fetched_at) VALUES (?, ?, ?)',
      [organizationId, JSON.stringify(departments), fetchedAt]);
  }

  async loadOrganizationEmail(organizationId: string): Promise<string | null> {
    const [row] = await this.db.query<{ email: string }>(
      'SELECT email FROM organization_info WHERE organization_id = ?', [organizationId]);
    return row?.email ?? null;
  }

  async saveOrganizationEmail(organizationId: string, email: string): Promise<void> {
    await this.db.run('INSERT OR REPLACE INTO organization_info (organization_id, email) VALUES (?, ?)', [organizationId, email]);
  }

  private toClient(row: ClientRow): Client {
    return { id: row.id, nit: String(row.nit), name: row.name, ...(Number(row.pending) === 1 ? { pending: true } : {}) };
  }
}

import { Injectable, inject } from '@angular/core';
import { CachedCredential, Session } from '../models';
import type { AuthStore } from './auth-store';
import { SqliteDatabase } from './sqlite-database.service';

interface SessionRow {
  email: string;
  name: string;
  user_id: string | null;
  organization_id: string | null;
  organization_name: string | null;
  token: string;
  refresh_token: string | null;
}

interface CredentialRow extends SessionRow {
  salt: string;
  hash: string;
}

const SESSION_COLUMNS = 'email, name, user_id, organization_id, organization_name, token, refresh_token';

/** Sesión y credenciales en la base SQLite cifrada del teléfono. */
@Injectable({ providedIn: 'root' })
export class SqliteAuthStore implements AuthStore {
  private db = inject(SqliteDatabase);

  async init(): Promise<void> {
    await this.db.open();
  }

  async loadSession(): Promise<Session | null> {
    const [row] = await this.db.query<SessionRow>(`SELECT ${SESSION_COLUMNS} FROM session WHERE id = 1`);
    return row ? { email: row.email, ...this.profileOf(row), token: row.token, refreshToken: row.refresh_token ?? undefined } : null;
  }

  async saveSession(session: Session): Promise<void> {
    await this.db.run(
      `INSERT OR REPLACE INTO session (id, ${SESSION_COLUMNS}) VALUES (1, ?, ?, ?, ?, ?, ?, ?)`,
      [session.email, session.name, session.userId ?? null, session.organizationId ?? null,
        session.organizationName ?? null, session.token, session.refreshToken ?? null]);
  }

  async clearSession(): Promise<void> {
    await this.db.run('DELETE FROM session');
  }

  async getCredential(email: string): Promise<CachedCredential | null> {
    const [row] = await this.db.query<CredentialRow>(
      `SELECT salt, hash, ${SESSION_COLUMNS} FROM credential WHERE email = ?`, [email]);
    return row
      ? { salt: row.salt, hash: row.hash, profile: this.profileOf(row), token: row.token, refreshToken: row.refresh_token ?? undefined }
      : null;
  }

  async saveCredential(email: string, credential: CachedCredential): Promise<void> {
    const { profile } = credential;
    await this.db.run(
      `INSERT OR REPLACE INTO credential (salt, hash, ${SESSION_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [credential.salt, credential.hash, email, profile.name, profile.userId ?? null, profile.organizationId ?? null,
        profile.organizationName ?? null, credential.token, credential.refreshToken ?? null]);
  }

  private profileOf(row: SessionRow) {
    return {
      name: row.name,
      userId: row.user_id ?? undefined,
      organizationId: row.organization_id ?? undefined,
      organizationName: row.organization_name ?? undefined
    };
  }
}

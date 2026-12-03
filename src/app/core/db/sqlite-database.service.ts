import { Injectable } from '@angular/core';
import { CapacitorSQLite, SQLiteConnection, SQLiteDBConnection } from '@capacitor-community/sqlite';
import { randomHex } from '../utils/crypto';
import { DB_NAME, LATEST_VERSION, MIGRATIONS } from './migrations';

/**
 * Base de datos local SQLite, CIFRADA con SQLCipher (solo en el teléfono: Android/iOS).
 *
 * La clave de cifrado se genera al azar la primera vez y la guarda el propio plugin en el almacén seguro del
 * sistema (en Android, EncryptedSharedPreferences con una llave del Keystore): la app nunca la maneja ni la escribe
 * en ningún otro lado. Es lo que corrige el error de la app Flutter, cuya base SQLite no está cifrada.
 *
 * En el navegador NO se usa (ahí no hay cifrado): ver LocalAuthStore.
 */
@Injectable({ providedIn: 'root' })
export class SqliteDatabase {
  private opening?: Promise<SQLiteDBConnection>;

  /** Abre la base una sola vez (y aplica las migraciones pendientes). Si falla, el siguiente llamado reintenta. */
  open(): Promise<SQLiteDBConnection> {
    this.opening ??= this.openConnection().catch((error: unknown) => {
      this.opening = undefined;
      throw error;
    });
    return this.opening;
  }

  async query<T>(sql: string, values: unknown[] = []): Promise<T[]> {
    const db = await this.open();
    const result = await db.query(sql, values);
    return (result.values ?? []) as T[];
  }

  async run(sql: string, values: unknown[] = []): Promise<void> {
    const db = await this.open();
    await db.run(sql, values);
  }

  /** Ejecuta varias sentencias en una sola transacción: o se aplican todas o ninguna. */
  async runBatch(statements: { statement: string; values?: unknown[] }[]): Promise<void> {
    const db = await this.open();
    await db.executeSet(statements, true);
  }

  private async openConnection(): Promise<SQLiteDBConnection> {
    const sqlite = new SQLiteConnection(CapacitorSQLite);

    if (!(await sqlite.isSecretStored()).result) {
      await sqlite.setEncryptionSecret(randomHex(32));
    }
    await sqlite.addUpgradeStatement(DB_NAME, MIGRATIONS);

    // Si la conexión ya existe (por ejemplo, al recargar la app en desarrollo) se reutiliza.
    const exists = (await sqlite.isConnection(DB_NAME, false)).result;
    const db = exists
      ? await sqlite.retrieveConnection(DB_NAME, false)
      : await sqlite.createConnection(DB_NAME, true, 'secret', LATEST_VERSION, false);
    await db.open();
    return db;
  }
}

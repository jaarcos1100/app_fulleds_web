import { DB_NAME, LATEST_VERSION, MIGRATIONS } from './migrations';

describe('migraciones de la base local', () => {
  it('las versiones son consecutivas, desde 1', () => {
    expect(MIGRATIONS.map(m => m.toVersion)).toEqual(MIGRATIONS.map((_, index) => index + 1));
  });

  it('la última versión coincide con la que se pide al abrir la base', () => {
    expect(LATEST_VERSION).toBe(MIGRATIONS.length);
  });

  it('cada migración trae sentencias', () => {
    for (const migration of MIGRATIONS) {
      expect(migration.statements.length).toBeGreaterThan(0);
    }
  });

  it('las sentencias de creación son idempotentes (IF NOT EXISTS)', () => {
    const creates = MIGRATIONS.flatMap(m => m.statements).filter(s => /^\s*CREATE TABLE/i.test(s));
    expect(creates.length).toBeGreaterThan(0);
    for (const sql of creates) {
      expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS/i);
    }
  });

  it('la versión 1 crea las tablas de sesión y credenciales, y ninguna guarda la contraseña', () => {
    const sql = MIGRATIONS[0].statements.join('\n');
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS session/);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS credential/);
    expect(sql).toMatch(/salt TEXT NOT NULL/);
    expect(sql).toMatch(/hash TEXT NOT NULL/);
    expect(sql).not.toMatch(/password/i);
  });

  it('la versión 2 crea la tabla de islas (una fila por organización) sin datos de acceso', () => {
    const sql = MIGRATIONS[1].statements.join('\n');
    expect(MIGRATIONS[1].toVersion).toBe(2);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS station/);
    expect(sql).toMatch(/organization_id TEXT PRIMARY KEY/);
    expect(sql).not.toMatch(/password|token|hash/i);
  });

  it('la versión 3 crea la tabla de clientes (con su índice) y la de la fecha de descarga, sin datos de contacto', () => {
    const sql = MIGRATIONS[2].statements.join('\n');
    expect(MIGRATIONS[2].toVersion).toBe(3);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS client \(/);
    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS idx_client_organization/);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS client_sync/);
    expect(sql).not.toMatch(/phone|email|address|password|token/i);
  });

  it('la versión 4 agrega la versión de sincronización, la marca de pendiente, los clientes pendientes y los departamentos', () => {
    const sql = MIGRATIONS[3].statements.join('\n');
    expect(MIGRATIONS[3].toVersion).toBe(4);
    expect(sql).toMatch(/ALTER TABLE client_sync ADD COLUMN version INTEGER NOT NULL DEFAULT 0/);
    expect(sql).toMatch(/ALTER TABLE client ADD COLUMN pending INTEGER NOT NULL DEFAULT 0/);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS client_pending/);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS location_catalog/);
    expect(sql).not.toMatch(/password|token/i);
  });

  it('la versión 5 crea la tabla de clientes por placa, sin repetir relaciones', () => {
    const sql = MIGRATIONS[4].statements.join('\n');
    expect(MIGRATIONS[4].toVersion).toBe(5);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS plate_client/);
    expect(sql).toMatch(/PRIMARY KEY \(organization_id, plaque, client_id\)/);
  });

  it('la versión 6 crea la tabla del correo de la organización', () => {
    expect(MIGRATIONS[5].toVersion).toBe(6);
    expect(MIGRATIONS[5].statements.join('\n')).toMatch(/CREATE TABLE IF NOT EXISTS organization_info/);
  });

  it('la versión 7 crea la tabla del catálogo de canastilla', () => {
    expect(MIGRATIONS[6].toVersion).toBe(7);
    expect(MIGRATIONS[6].statements.join('\n')).toMatch(/CREATE TABLE IF NOT EXISTS basket/);
  });

  it('la versión 8 crea las tablas de ventas, turnos y estado de trabajo del equipo', () => {
    const sql = MIGRATIONS[7].statements.join('\n');
    expect(MIGRATIONS[7].toVersion).toBe(8);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS sale \(\s*id TEXT PRIMARY KEY/);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS shift \(\s*client_id TEXT PRIMARY KEY/);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS app_state \(\s*key TEXT PRIMARY KEY/);
  });

  it('la sesión admite una sola fila', () => {
    expect(MIGRATIONS[0].statements.join('\n')).toMatch(/id INTEGER PRIMARY KEY CHECK \(id = 1\)/);
  });

  it('la base tiene nombre', () => {
    expect(DB_NAME).toBeTruthy();
  });
});

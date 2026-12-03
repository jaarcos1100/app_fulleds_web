import { TestBed } from '@angular/core/testing';
import { CachedCredential, Session } from '../models';
import { SqliteAuthStore } from './sqlite-auth-store';
import { SqliteDatabase } from './sqlite-database.service';

const session: Session = {
  email: 'islero@fullcolombia.com', name: 'Carlos Mesa', userId: 'u1', organizationId: 'o1',
  organizationName: 'Estación Central', token: 'tok', refreshToken: 'ref'
};

/**
 * No hay SQLite real en las pruebas (solo existe en el teléfono): aquí se comprueba el SQL y los parámetros que se
 * envían y cómo se convierten las filas. El cifrado y la base real se prueban en un equipo.
 */
describe('SqliteAuthStore', () => {
  let db: { open: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn>; run: ReturnType<typeof vi.fn> };
  let store: SqliteAuthStore;

  beforeEach(() => {
    db = { open: vi.fn().mockResolvedValue(undefined), query: vi.fn().mockResolvedValue([]), run: vi.fn().mockResolvedValue(undefined) };
    TestBed.configureTestingModule({ providers: [{ provide: SqliteDatabase, useValue: db }] });
    store = TestBed.inject(SqliteAuthStore);
  });

  it('init abre la base', async () => {
    await store.init();
    expect(db.open).toHaveBeenCalledOnce();
  });

  it('guarda la sesión en la fila 1, con los 7 valores en el orden de las columnas', async () => {
    await store.saveSession(session);

    const [sql, values] = db.run.mock.calls[0];
    expect(sql).toContain('INSERT OR REPLACE INTO session (id, email, name, user_id, organization_id, organization_name, token, refresh_token)');
    expect(sql).toContain('VALUES (1, ?, ?, ?, ?, ?, ?, ?)');
    expect(values).toEqual(['islero@fullcolombia.com', 'Carlos Mesa', 'u1', 'o1', 'Estación Central', 'tok', 'ref']);
  });

  it('los datos opcionales ausentes se guardan como NULL', async () => {
    await store.saveSession({ email: 'a@x.co', name: 'A', token: 't' });
    expect(db.run.mock.calls[0][1]).toEqual(['a@x.co', 'A', null, null, null, 't', null]);
  });

  it('lee la sesión y convierte NULL en datos ausentes', async () => {
    db.query.mockResolvedValue([{
      email: 'a@x.co', name: 'A', user_id: null, organization_id: 'o1', organization_name: null, token: 't', refresh_token: null
    }]);

    expect(await store.loadSession()).toEqual({
      email: 'a@x.co', name: 'A', userId: undefined, organizationId: 'o1', organizationName: undefined, token: 't', refreshToken: undefined
    });
    expect(db.query.mock.calls[0][0]).toContain('FROM session WHERE id = 1');
  });

  it('sin fila no hay sesión', async () => {
    expect(await store.loadSession()).toBeNull();
  });

  it('borrar la sesión no toca las credenciales', async () => {
    await store.clearSession();
    expect(db.run).toHaveBeenCalledWith('DELETE FROM session');
  });

  it('guarda una credencial con sus 9 valores en el orden de las columnas', async () => {
    const credential: CachedCredential = {
      salt: 'salt', hash: 'hash', profile: { name: 'Carlos', userId: 'u1', organizationId: 'o1', organizationName: 'EDS' },
      token: 'tok', refreshToken: 'ref'
    };

    await store.saveCredential('a@x.co', credential);

    const [sql, values] = db.run.mock.calls[0];
    expect(sql).toContain('INSERT OR REPLACE INTO credential (salt, hash, email, name, user_id, organization_id, organization_name, token, refresh_token)');
    expect(sql).toContain('VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    expect(values).toEqual(['salt', 'hash', 'a@x.co', 'Carlos', 'u1', 'o1', 'EDS', 'tok', 'ref']);
  });

  it('la contraseña nunca viaja a la base: solo sal y hash', async () => {
    await store.saveCredential('a@x.co', { salt: 's', hash: 'h', profile: { name: 'A' }, token: 't' });
    expect(JSON.stringify(db.run.mock.calls[0])).not.toMatch(/password|contrase/i);
  });

  it('busca la credencial por correo con parámetro (no concatena el correo en el SQL)', async () => {
    db.query.mockResolvedValue([{
      salt: 's', hash: 'h', email: 'a@x.co', name: 'A', user_id: 'u1', organization_id: null, organization_name: null, token: 't', refresh_token: 'r'
    }]);

    const credential = await store.getCredential("a@x.co' OR '1'='1");

    expect(db.query.mock.calls[0][0]).toContain('WHERE email = ?');
    expect(db.query.mock.calls[0][0]).not.toContain('OR');
    expect(db.query.mock.calls[0][1]).toEqual(["a@x.co' OR '1'='1"]);
    expect(credential).toEqual({
      salt: 's', hash: 'h', profile: { name: 'A', userId: 'u1', organizationId: undefined, organizationName: undefined }, token: 't', refreshToken: 'r'
    });
  });

  it('una credencial inexistente es null', async () => {
    expect(await store.getCredential('nadie@x.co')).toBeNull();
  });
});

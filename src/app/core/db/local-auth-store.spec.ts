import { TestBed } from '@angular/core/testing';
import { CachedCredential, Session } from '../models';
import { LocalAuthStore } from './local-auth-store';

const session: Session = {
  email: 'islero@fullcolombia.com', name: 'Carlos Mesa', userId: 'u1', organizationId: 'o1',
  organizationName: 'Estación Central', token: 'tok', refreshToken: 'ref'
};

const credential: CachedCredential = {
  salt: 'aa'.repeat(16), hash: 'bb'.repeat(32),
  profile: { name: 'Carlos Mesa', userId: 'u1', organizationId: 'o1', organizationName: 'Estación Central' },
  token: 'tok', refreshToken: 'ref'
};

describe('LocalAuthStore', () => {
  let store: LocalAuthStore;

  beforeEach(() => {
    localStorage.clear();
    store = TestBed.inject(LocalAuthStore);
  });

  it('no hay sesión al principio', async () => {
    expect(await store.loadSession()).toBeNull();
  });

  it('guarda, lee y borra la sesión', async () => {
    await store.saveSession(session);
    expect(await store.loadSession()).toEqual(session);

    await store.clearSession();
    expect(await store.loadSession()).toBeNull();
  });

  it('guarda varias credenciales sin pisarse y borrar la sesión no las toca', async () => {
    await store.saveCredential('a@x.co', credential);
    await store.saveCredential('b@x.co', { ...credential, token: 'otro' });
    await store.saveSession(session);
    await store.clearSession();

    expect(await store.getCredential('a@x.co')).toEqual(credential);
    expect((await store.getCredential('b@x.co'))?.token).toBe('otro');
    expect(await store.getCredential('nadie@x.co')).toBeNull();
  });

  it('volver a guardar las credenciales de un correo las reemplaza', async () => {
    await store.saveCredential('a@x.co', credential);
    await store.saveCredential('a@x.co', { ...credential, hash: 'cc'.repeat(32) });
    expect((await store.getCredential('a@x.co'))?.hash).toBe('cc'.repeat(32));
  });

  it.each([
    ['un texto suelto (formato antiguo)', JSON.stringify({ 'a@x.co': 'abc123' })],
    ['una lista', JSON.stringify(['a'])],
    ['JSON dañado', '{no es json']
  ])('ignora datos guardados con formato inválido: %s', async (_name, raw) => {
    localStorage.setItem('eds.cachedCreds', raw);
    expect(await store.getCredential('a@x.co')).toBeNull();
    await expect(store.saveCredential('b@x.co', credential)).resolves.toBeUndefined();
    expect(await store.getCredential('b@x.co')).toEqual(credential);
  });
});

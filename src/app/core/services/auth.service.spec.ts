import { TestBed } from '@angular/core/testing';
import { fakeAuthApi, makeLoginResponse } from '../../../testing/fake-auth-api';
import { ApiError } from '../api/api-error';
import { AUTH_STORE, AuthStore } from '../db/auth-store';
import { LocalAuthStore } from '../db/local-auth-store';
import { MOCK_ISLANDS } from '../data/mock-catalog';
import { AuthService } from './auth.service';
import { NetworkService } from './network.service';

describe('AuthService', () => {
  let auth: AuthService;
  let network: NetworkService;
  let api: ReturnType<typeof fakeAuthApi>;

  /** Crea el servicio como si la app se abriera de nuevo (el almacenamiento local se conserva). */
  const create = async () => {
    TestBed.resetTestingModule();
    api = fakeAuthApi();
    TestBed.configureTestingModule({ providers: [api.provider] });
    auth = TestBed.inject(AuthService);
    network = TestBed.inject(NetworkService);
    network.set(true);
    await auth.init();
  };

  beforeEach(async () => {
    localStorage.clear();
    await create();
  });

  describe('con conexión', () => {
    it('inicia sesión con los datos que devuelve el backend', async () => {
      const mode = await auth.login('Juan.Perez@FullColombia.com', '123456');

      expect(mode).toBe('online');
      expect(auth.session()).toEqual({
        email: 'juan.perez@fullcolombia.com',
        name: 'Juan Perez',
        userId: 'user-1',
        organizationId: 'org-1',
        organizationName: 'Estación Central',
        token: 'access-token',
        refreshToken: 'refresh-token'
      });
    });

    it('envía el correo tal como se escribió: el backend lo busca sin normalizar mayúsculas', async () => {
      await auth.login('  Juan.Perez@FullColombia.com ', '123456');
      expect(api.login).toHaveBeenCalledWith('Juan.Perez@FullColombia.com', '123456');
    });

    it('si el backend no trae nombre, lo arma desde el correo', async () => {
      api.login.mockResolvedValue(makeLoginResponse('ana.gomez@x.co', { user: { _id: 'u', name: '', email: 'ana.gomez@x.co' } }));
      await auth.login('ana.gomez@x.co', '123456');
      expect(auth.session()?.name).toBe('Ana Gomez');
    });

    it('la sesión sobrevive a recargar la app', async () => {
      await auth.login('islero@fullcolombia.com', '123456');
      await create();
      expect(auth.session()?.email).toBe('islero@fullcolombia.com');
      expect(auth.session()?.token).toBe('access-token');
    });

    it('propaga el error del backend y no deja sesión', async () => {
      api.login.mockRejectedValue(new ApiError('CREDENTIALS'));

      await expect(auth.login('islero@fullcolombia.com', 'mala')).rejects.toThrow('Correo o contraseña incorrectos.');
      expect(auth.session()).toBeNull();
    });

    it('rechaza a un usuario sin organización', async () => {
      api.login.mockResolvedValue(makeLoginResponse('a@b.co', { user_has_organizations: false, organization: null }));
      await expect(auth.login('a@b.co', '123456')).rejects.toThrow('no pertenece a ninguna organización');
      expect(auth.session()).toBeNull();
    });

    it('rechaza una cuenta que no es de FullEDS Web', async () => {
      api.login.mockResolvedValue(makeLoginResponse('a@b.co', { organization: { _id: 'o', name: 'X', typePlatform: 'fullsuit' } }));
      await expect(auth.login('a@b.co', '123456')).rejects.toThrow('no es de FullEDS Web');
      expect(auth.session()).toBeNull();
    });

    it('una cuenta rechazada no queda guardada para entrar sin conexión', async () => {
      api.login.mockResolvedValue(makeLoginResponse('a@b.co', { organization: { _id: 'o', name: 'X', typePlatform: 'fullsuit' } }));
      await expect(auth.login('a@b.co', '123456')).rejects.toThrow();

      network.set(false);
      await expect(auth.login('a@b.co', '123456')).rejects.toThrow(/nunca ha iniciado sesión/);
    });

    it('guarda un hash con sal y nunca la contraseña', async () => {
      await auth.login('islero@fullcolombia.com', 'MiClaveSecreta9');

      const stored = JSON.stringify(Object.fromEntries(Object.entries(localStorage)));
      expect(stored).not.toContain('MiClaveSecreta9');
      const cached = JSON.parse(localStorage.getItem('eds.cachedCreds') ?? '{}')['islero@fullcolombia.com'];
      expect(cached.salt).toMatch(/^[0-9a-f]{32}$/);
      expect(cached.hash).toMatch(/^[0-9a-f]{64}$/);
    });
  });

  describe('sin conexión', () => {
    const signInAndOut = async (password = '123456') => {
      await auth.login('islero@fullcolombia.com', password);
      auth.logout();
    };

    it('rechaza a un usuario que nunca inició sesión en el dispositivo', async () => {
      network.set(false);
      await expect(auth.login('nuevo@fullcolombia.com', '123456')).rejects.toThrow(/nunca ha iniciado sesión/);
      expect(auth.session()).toBeNull();
      expect(api.login).not.toHaveBeenCalled();
    });

    it('deja entrar con las credenciales que ya usó antes y restaura su perfil', async () => {
      await signInAndOut();
      network.set(false);

      const mode = await auth.login('islero@fullcolombia.com', '123456');

      expect(mode).toBe('offline');
      expect(auth.session()).toMatchObject({
        email: 'islero@fullcolombia.com', name: 'Juan Perez', organizationName: 'Estación Central', token: 'access-token'
      });
      expect(api.login).toHaveBeenCalledTimes(1);
    });

    it('no distingue mayúsculas en el correo', async () => {
      await signInAndOut();
      network.set(false);
      expect(await auth.login('ISLERO@FullColombia.com', '123456')).toBe('offline');
    });

    it('rechaza una contraseña incorrecta', async () => {
      await signInAndOut();
      network.set(false);

      await expect(auth.login('islero@fullcolombia.com', 'otraclave')).rejects.toThrow('Contraseña incorrecta.');
      expect(auth.session()).toBeNull();
    });

    it('ignora credenciales guardadas con un formato antiguo', async () => {
      localStorage.setItem('eds.cachedCreds', JSON.stringify({ 'islero@fullcolombia.com': 'abc123' }));
      network.set(false);
      await expect(auth.login('islero@fullcolombia.com', '123456')).rejects.toThrow(/nunca ha iniciado sesión/);
    });
  });

  describe('con red pero sin servidor', () => {
    it('usa las credenciales guardadas si el servidor no responde', async () => {
      await auth.login('islero@fullcolombia.com', '123456');
      auth.logout();
      api.login.mockRejectedValue(new ApiError('NETWORK'));

      const mode = await auth.login('islero@fullcolombia.com', '123456');

      expect(mode).toBe('offline');
      expect(auth.session()?.email).toBe('islero@fullcolombia.com');
    });

    it('avisa si además el usuario nunca inició sesión en el dispositivo', async () => {
      api.login.mockRejectedValue(new ApiError('NETWORK'));
      await expect(auth.login('nuevo@fullcolombia.com', '123456')).rejects.toThrow(/nunca ha iniciado sesión/);
    });

    it('no usa las credenciales guardadas cuando el servidor SÍ responde que son inválidas', async () => {
      await auth.login('islero@fullcolombia.com', '123456');
      auth.logout();
      api.login.mockRejectedValue(new ApiError('CREDENTIALS'));

      await expect(auth.login('islero@fullcolombia.com', '123456')).rejects.toThrow('Correo o contraseña incorrectos.');
      expect(auth.session()).toBeNull();
    });
  });

  it('guarda la isla elegida', async () => {
    auth.selectIsland(MOCK_ISLANDS[0]);
    expect(auth.island()?.id).toBe(MOCK_ISLANDS[0].id);

    await create();
    expect(auth.island()?.id).toBe(MOCK_ISLANDS[0].id);
  });

  it('cerrar sesión borra la sesión y la isla, pero conserva las credenciales para entrar sin conexión', async () => {
    await auth.login('islero@fullcolombia.com', '123456');
    auth.selectIsland(MOCK_ISLANDS[0]);

    auth.logout();

    expect(auth.session()).toBeNull();
    expect(auth.island()).toBeNull();
    await create();
    expect(auth.session()).toBeNull();
    expect(auth.island()).toBeNull();
    expect(localStorage.getItem('eds.cachedCreds')).not.toBeNull();
  });

  describe('almacenamiento local', () => {
    /** Un almacén que siempre falla (disco lleno, base dañada, plugin sin permisos...). */
    const brokenStore = (): AuthStore => {
      const fail = async () => { throw new Error('almacén roto'); };
      return { init: fail, loadSession: fail, saveSession: fail, clearSession: fail, getCredential: fail, saveCredential: fail };
    };

    const createWith = (store: AuthStore) => {
      TestBed.resetTestingModule();
      api = fakeAuthApi();
      TestBed.configureTestingModule({ providers: [api.provider, { provide: AUTH_STORE, useValue: store }] });
      auth = TestBed.inject(AuthService);
      TestBed.inject(NetworkService).set(true);
    };

    beforeEach(() => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('en el navegador usa el almacén local (en el teléfono usa SQLite cifrada)', () => {
      TestBed.resetTestingModule();
      expect(TestBed.inject(AUTH_STORE)).toBeInstanceOf(LocalAuthStore);
    });

    it('init carga la sesión guardada', async () => {
      await auth.login('islero@fullcolombia.com', '123456');
      await create();
      expect(auth.session()?.email).toBe('islero@fullcolombia.com');
    });

    it('si el almacén no abre, init no lanza y la app arranca sin sesión', async () => {
      createWith(brokenStore());
      await expect(auth.init()).resolves.toBeUndefined();
      expect(auth.session()).toBeNull();
    });

    it('si no se puede guardar, el inicio de sesión sigue funcionando en memoria', async () => {
      createWith(brokenStore());

      expect(await auth.login('islero@fullcolombia.com', '123456')).toBe('online');
      expect(auth.session()?.email).toBe('islero@fullcolombia.com');
      expect(console.warn).toHaveBeenCalled();
    });

    it('si no se pueden leer las credenciales sin conexión, avisa que nunca inició sesión', async () => {
      createWith(brokenStore());
      TestBed.inject(NetworkService).set(false);

      await expect(auth.login('islero@fullcolombia.com', '123456')).rejects.toThrow(/nunca ha iniciado sesión/);
    });

    it('cerrar sesión no falla si el almacén falla', async () => {
      createWith(brokenStore());
      await auth.login('islero@fullcolombia.com', '123456');

      expect(() => auth.logout()).not.toThrow();
      expect(auth.session()).toBeNull();
    });
  });
});

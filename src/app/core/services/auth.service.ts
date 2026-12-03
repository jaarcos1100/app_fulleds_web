import { Injectable, signal, inject } from '@angular/core';
import { ApiError, toApiError } from '../api/api-error';
import { AuthApiService, LoginResponse } from '../api/auth-api.service';
import { AUTH_STORE } from '../db/auth-store';
import { Island, Session } from '../models';
import { hashPassword, randomSalt } from '../utils/crypto';
import { NetworkService } from './network.service';
import { StorageService } from './storage.service';

export type LoginMode = 'online' | 'offline';

/** Las cuentas de estación que usan esta app son de FullEDS Web (el backend rechaza las demás en /station). */
const ALLOWED_PLATFORM = 'fulledsweb';

/**
 * Sesión del islero e isla de trabajo. Para cambiar de isla hay que cerrar sesión.
 *
 * La sesión y las credenciales para entrar sin conexión se guardan en la base SQLite cifrada del teléfono
 * (ver AUTH_STORE). Se cargan al arrancar la app con `init()`, antes de mostrar la primera pantalla.
 *
 * PROVISIONAL: el inicio de sesión sin conexión con contraseña existe para poder probar la app y puede cambiar o
 * eliminarse (decisión pendiente). En el navegador de desarrollo todo se guarda sin cifrar.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private storage = inject(StorageService);
  private store = inject(AUTH_STORE);
  private network = inject(NetworkService);
  private api = inject(AuthApiService);

  readonly session = signal<Session | null>(null);
  readonly island = signal<Island | null>(this.storage.get<Island | null>('island', null));

  /** Carga la sesión guardada. Se llama al arrancar la app (ver app.module). Nunca lanza. */
  async init(): Promise<void> {
    try {
      await this.store.init();
      this.session.set(await this.store.loadSession());
    } catch (error) {
      console.warn('[Auth] no se pudo abrir el almacenamiento local; se inicia sin sesión guardada', error);
    }
  }

  /**
   * Con conexión valida contra el backend y guarda un hash (con sal) de la contraseña; sin conexión, o si el
   * servidor no responde, solo deja entrar a quien ya inició sesión antes en este dispositivo.
   * Lanza un Error con un mensaje listo para mostrar al usuario.
   */
  async login(email: string, password: string): Promise<LoginMode> {
    const typed = email.trim();
    const key = typed.toLowerCase();

    if (this.network.online()) {
      try {
        // El correo se envía tal como se escribió: el backend lo busca sin normalizar mayúsculas.
        const response = await this.api.login(typed, password);
        const session = this.toSession(key, response);
        await this.cacheCredentials(key, password, session);
        await this.start(session);
        return 'online';
      } catch (error) {
        const apiError = toApiError(error, 'No fue posible iniciar sesión.');
        if (apiError.code !== 'NETWORK') {
          throw apiError;
        }
        // No hay servidor al otro lado: se intenta con las credenciales guardadas.
      }
    }
    return this.loginOffline(key, password);
  }

  /** El token de la sesión ya venció (se lee su fecha de vencimiento, sin llamar al servidor). Si no se puede leer, no. */
  tokenExpired(): boolean {
    try {
      const payload = this.session()?.token.split('.')[1];
      if (!payload) {
        return false;
      }
      const { exp } = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: number };
      return typeof exp === 'number' && exp * 1000 <= Date.now();
    } catch {
      return false;
    }
  }

  selectIsland(island: Island): void {
    this.island.set(island);
    this.storage.set('island', island);
  }

  logout(): void {
    this.session.set(null);
    this.island.set(null);
    this.storage.remove('island');
    void this.safely(() => this.store.clearSession(), 'borrar la sesión');
  }

  private async loginOffline(key: string, password: string): Promise<LoginMode> {
    let entry = null;
    try {
      entry = await this.store.getCredential(key);
    } catch (error) {
      console.warn('[Auth] no se pudieron leer las credenciales guardadas', error);
    }
    if (!entry) {
      throw new Error('Sin conexión: este usuario nunca ha iniciado sesión en este dispositivo.');
    }
    if (await hashPassword(password, entry.salt) !== entry.hash) {
      throw new Error('Contraseña incorrecta.');
    }
    await this.start({ email: key, ...entry.profile, token: entry.token, refreshToken: entry.refreshToken });
    return 'offline';
  }

  private toSession(key: string, response: LoginResponse): Session {
    const organization = response.organization;
    if (!response.user_has_organizations || !organization) {
      throw new ApiError('NO_ORGANIZATION');
    }
    if (organization.typePlatform !== ALLOWED_PLATFORM) {
      throw new ApiError('NOT_FULLEDSWEB');
    }
    return {
      email: key,
      name: response.user.name?.trim() || this.nameFromEmail(key),
      userId: response.user._id,
      organizationId: organization._id,
      organizationName: organization.name,
      token: response.token.access_token,
      refreshToken: response.token.refresh_token
    };
  }

  private async cacheCredentials(key: string, password: string, session: Session): Promise<void> {
    const salt = randomSalt();
    const { email: _email, token, refreshToken, ...profile } = session;
    const credential = { salt, hash: await hashPassword(password, salt), profile, token, refreshToken };
    await this.safely(() => this.store.saveCredential(key, credential), 'guardar las credenciales');
  }

  private nameFromEmail(email: string): string {
    return email.split('@')[0].replace(/[._]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  }

  private async start(session: Session): Promise<void> {
    this.session.set(session);
    await this.safely(() => this.store.saveSession(session), 'guardar la sesión');
  }

  /** Si no se puede guardar, el inicio de sesión sigue funcionando (solo en memoria) y se deja constancia en consola. */
  private async safely(action: () => Promise<void>, what: string): Promise<void> {
    try {
      await action();
    } catch (error) {
      console.warn(`[Auth] no se pudo ${what}`, error);
    }
  }
}

import { Provider } from '@angular/core';
import { AuthApiService, LoginResponse } from '../app/core/api/auth-api.service';

/** Respuesta de login como la arma el backend para una cuenta FullEDS Web con organización. */
export function makeLoginResponse(email: string, overrides: Partial<LoginResponse> = {}): LoginResponse {
  return {
    user: { _id: 'user-1', name: 'Juan Perez', email, platform: 'fulledsweb' },
    user_has_organizations: true,
    token: { access_token: 'access-token', refresh_token: 'refresh-token' },
    organization: { _id: 'org-1', name: 'Estación Central', typePlatform: 'fulledsweb' },
    isAdmin: false,
    ...overrides
  };
}

/** Backend de login simulado: cualquier correo entra. Los tests que lo necesiten pueden reemplazar `login`. */
export function fakeAuthApi(): { provider: Provider; login: ReturnType<typeof vi.fn> } {
  const login = vi.fn(async (email: string) => makeLoginResponse(email));
  return { provider: { provide: AuthApiService, useValue: { login } }, login };
}

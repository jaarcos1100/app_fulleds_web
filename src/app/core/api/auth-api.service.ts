import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiError, toApiError } from './api-error';

const REQUEST_TIMEOUT_MS = 15_000;

/** Respuesta de `POST /auth/login` (módulo auth del backend FullSuit). */
export interface LoginResponse {
  user: { _id: string; name?: string; email: string; nit?: string; platform?: string };
  user_has_organizations: boolean;
  token: { access_token: string; refresh_token: string };
  organization: { _id?: string; name?: string; typePlatform?: string } | null;
  isAdmin?: boolean;
}

/** Llamadas de autenticación al backend. El resto de la app no usa HttpClient directamente para esto. */
@Injectable({ providedIn: 'root' })
export class AuthApiService {
  private http = inject(HttpClient);

  /** Inicia sesión. Lanza ApiError (con `code`) si no se pudo, incluido `NETWORK` si no hay servidor. */
  async login(email: string, password: string): Promise<LoginResponse> {
    if (!environment.apiUrl) {
      throw new ApiError('NOT_CONFIGURED');
    }
    try {
      // `plainPassword`: la contraseña viaja por HTTPS (en release la app no permite http) y el backend calcula el
      // formato en que la guarda. El front web y la app Flutter siguen enviando `password` = sha1(contraseña).
      const body = { email, plainPassword: password };
      const response = await firstValueFrom(
        this.http.post<{ success: boolean; body: LoginResponse }>(`${environment.apiUrl}/auth/login`, body)
          .pipe(timeout(REQUEST_TIMEOUT_MS)));
      return response.body;
    } catch (error) {
      throw toApiError(error, 'No fue posible iniciar sesión.');
    }
  }
}

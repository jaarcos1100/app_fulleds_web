import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { environment } from '../../../environments/environment';
import { AuthService } from '../services/auth.service';

/** Agrega `Authorization: Bearer <token>` solo a las llamadas al backend (nunca a otras direcciones ni al login). */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  // Se compara con "/" al final: sin eso, "http://api.test.malo.com" contaría como "http://api.test" y se filtraría el token.
  const isApiCall = !!environment.apiUrl && (req.url === environment.apiUrl || req.url.startsWith(`${environment.apiUrl}/`));
  if (!isApiCall || req.url.endsWith('/auth/login')) {
    return next(req);
  }
  const token = inject(AuthService).session()?.token;
  return token ? next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } })) : next(req);
};

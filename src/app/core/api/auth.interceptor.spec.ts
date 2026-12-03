import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { AuthService } from '../services/auth.service';
import { authInterceptor } from './auth.interceptor';

describe('authInterceptor', () => {
  let http: HttpClient;
  let controller: HttpTestingController;
  const session = { token: 'mi-token' as string | undefined };
  const originalUrl = environment.apiUrl;

  beforeEach(() => {
    environment.apiUrl = 'http://api.test';
    session.token = 'mi-token';
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { session: () => (session.token ? { token: session.token } : null) } }
      ]
    });
    http = TestBed.inject(HttpClient);
    controller = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    environment.apiUrl = originalUrl;
    controller.verify();
  });

  const headerOf = (url: string) => {
    http.get(url).subscribe();
    const request = controller.expectOne(url);
    request.flush({});
    return request.request.headers.get('Authorization');
  };

  it('agrega el token a las llamadas al backend', () => {
    expect(headerOf('http://api.test/station/list/1')).toBe('Bearer mi-token');
  });

  it('no envía el token a otras direcciones', () => {
    expect(headerOf('http://otro-sitio.com/datos')).toBeNull();
  });

  it('no agrega el token al login', () => {
    expect(headerOf('http://api.test/auth/login')).toBeNull();
  });

  it('un dominio que solo empieza igual no cuenta como el backend (no se filtra el token)', () => {
    expect(headerOf('http://api.test.malo.com/station')).toBeNull();
    expect(headerOf('http://api.testing/x')).toBeNull();
  });

  it('sin sesión no agrega encabezado', () => {
    session.token = undefined;
    expect(headerOf('http://api.test/station/list/1')).toBeNull();
  });
});

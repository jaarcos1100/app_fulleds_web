import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { makeLoginResponse } from '../../../testing/fake-auth-api';
import { AuthApiService } from './auth-api.service';

const LOGIN_URL = 'http://api.test/auth/login';

describe('AuthApiService', () => {
  let service: AuthApiService;
  let http: HttpTestingController;
  const originalUrl = environment.apiUrl;

  beforeEach(() => {
    environment.apiUrl = 'http://api.test';
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(AuthApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    environment.apiUrl = originalUrl;
    vi.useRealTimers();
    http.verify();
  });

  /** El login es asíncrono: se espera a que la petición salga. */
  const sentRequest = async (): Promise<TestRequest> => {
    let found: TestRequest[] = [];
    await vi.waitFor(() => {
      found = http.match(LOGIN_URL);
      if (found.length === 0) {
        throw new Error('la petición aún no sale');
      }
    });
    return found[0];
  };

  it('hace POST a /auth/login con el correo y la contraseña en plainPassword y devuelve el cuerpo', async () => {
    const result = service.login('islero@fullcolombia.com', '123456');

    const request = await sentRequest();
    expect(request.request.method).toBe('POST');
    // La contraseña va en plainPassword (el backend calcula el formato guardado); no se envía el campo sha1 `password`.
    expect(request.request.body).toEqual({ email: 'islero@fullcolombia.com', plainPassword: '123456' });
    request.flush({ success: true, body: makeLoginResponse('islero@fullcolombia.com') });

    expect((await result).token.access_token).toBe('access-token');
  });

  it('traduce el error de credenciales del backend', async () => {
    const result = service.login('a@b.co', 'mala');
    const request = await sentRequest();
    request.flush(
      { success: false, body: { message: 'USER_OR_PASSWORD_INCORRECT', status: 401 } },
      { status: 400, statusText: 'Bad Request' });

    await expect(result).rejects.toMatchObject({ code: 'CREDENTIALS' });
  });

  it('un fallo de conexión es un error de red', async () => {
    const result = service.login('a@b.co', '123456');
    const request = await sentRequest();
    request.error(new ProgressEvent('error'));

    await expect(result).rejects.toMatchObject({ code: 'NETWORK' });
  });

  it('un tiempo de espera agotado es un error de red', async () => {
    vi.useFakeTimers();
    const result = service.login('a@b.co', '123456');
    const assertion = expect(result).rejects.toMatchObject({ code: 'NETWORK' });
    await sentRequest();

    await vi.advanceTimersByTimeAsync(16_000);

    await assertion;
  });

  it('sin dirección del servidor configurada falla sin hacer ninguna llamada', async () => {
    environment.apiUrl = '';
    await expect(service.login('a@b.co', '123456')).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
    http.expectNone(() => true);
  });
});

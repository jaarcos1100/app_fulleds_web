import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { sampleIsles } from '../../../testing/station-fixtures';
import { StationApiService } from './station-api.service';

const URL = 'http://api.test/station/list/org-1';

describe('StationApiService', () => {
  let service: StationApiService;
  let http: HttpTestingController;
  const originalUrl = environment.apiUrl;

  beforeEach(() => {
    environment.apiUrl = 'http://api.test';
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(StationApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    environment.apiUrl = originalUrl;
    vi.useRealTimers();
    http.verify();
  });

  it('hace GET a /station/list/:idOrganization y devuelve las islas', async () => {
    const result = service.list('org-1');

    const request = http.expectOne(URL);
    expect(request.request.method).toBe('GET');
    request.flush({ success: true, body: { isles: sampleIsles(), items: [] } });

    expect((await result).isles).toHaveLength(1);
  });

  it('codifica el id de la organización en la dirección', async () => {
    const result = service.list('a/b c');
    http.expectOne('http://api.test/station/list/a%2Fb%20c').flush({ success: true, body: { isles: [] } });
    expect((await result).isles).toEqual([]);
  });

  it.each([
    ['sin cuerpo', { success: true }],
    ['sin lista de islas', { success: true, body: {} }],
    ['con las islas en otro formato', { success: true, body: { isles: 'no es una lista' } }]
  ])('una respuesta %s se rechaza con un mensaje claro', async (_name, payload) => {
    const result = service.list('org-1');
    http.expectOne(URL).flush(payload);

    await expect(result).rejects.toMatchObject({ code: 'UNKNOWN', message: 'La respuesta del servidor no tiene el formato esperado.' });
  });

  it('un token vencido (401, formato del middleware) es UNAUTHORIZED', async () => {
    const result = service.list('org-1');
    http.expectOne(URL).flush({ ok: false, err: { name: 'TokenExpiredError' } }, { status: 401, statusText: 'Unauthorized' });

    await expect(result).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('una organización a la que no pertenece es FORBIDDEN (403)', async () => {
    const result = service.list('org-1');
    http.expectOne(URL).flush({ success: false, body: { message: 'ORGANIZATION_FORBIDDEN', status: 403 } }, { status: 403, statusText: 'Forbidden' });

    await expect(result).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('una organización que no es FullEDS Web se reconoce', async () => {
    const result = service.list('org-1');
    http.expectOne(URL).flush({ success: false, body: { message: 'ORGANIZATION_NOT_FULLEDSWEB' } }, { status: 400, statusText: 'Bad Request' });

    await expect(result).rejects.toMatchObject({ code: 'NOT_FULLEDSWEB' });
  });

  it('un error desconocido dice que no se pudieron cargar las islas', async () => {
    const result = service.list('org-1');
    http.expectOne(URL).flush({ success: false, body: { message: 'ALGO_NUEVO' } }, { status: 400, statusText: 'Bad Request' });

    await expect(result).rejects.toMatchObject({ code: 'UNKNOWN', message: 'No fue posible cargar las islas.' });
  });

  it('un fallo de conexión es un error de red', async () => {
    const result = service.list('org-1');
    http.expectOne(URL).error(new ProgressEvent('error'));

    await expect(result).rejects.toMatchObject({ code: 'NETWORK' });
  });

  it('un tiempo de espera agotado es un error de red', async () => {
    vi.useFakeTimers();
    const result = service.list('org-1');
    const assertion = expect(result).rejects.toMatchObject({ code: 'NETWORK' });

    await vi.advanceTimersByTimeAsync(16_000);

    await assertion;
    http.match(URL);
  });

  it('sin dirección del servidor configurada falla sin hacer ninguna llamada', async () => {
    environment.apiUrl = '';
    await expect(service.list('org-1')).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
    http.expectNone(() => true);
  });
});

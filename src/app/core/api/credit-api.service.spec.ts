import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { CreditApiService } from './credit-api.service';

const URL = 'http://api.test/station/credit/org-1/client/cli-1';

describe('CreditApiService', () => {
  let service: CreditApiService;
  let http: HttpTestingController;
  const originalUrl = environment.apiUrl;

  beforeEach(() => {
    environment.apiUrl = 'http://api.test';
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(CreditApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    environment.apiUrl = originalUrl;
    http.verify();
  });

  it('hace GET a /station/credit/:idOrganization/client/:idClient y devuelve el saldo', async () => {
    const result = service.balance('org-1', 'cli-1');

    const request = http.expectOne(URL);
    expect(request.request.method).toBe('GET');
    request.flush({ success: true, body: { _id: 'cli-1', nit: '900', credit: 250000.5 } });

    expect(await result).toBe(250000.5);
  });

  it('un cliente sin cupo registrado tiene 0', async () => {
    const result = service.balance('org-1', 'cli-1');
    http.expectOne(URL).flush({ success: true, body: { _id: 'cli-1' } });

    expect(await result).toBe(0);
  });

  it('codifica los ids en la dirección', async () => {
    const result = service.balance('a/b', 'c d');
    http.expectOne('http://api.test/station/credit/a%2Fb/client/c%20d').flush({ success: true, body: { credit: 1 } });
    expect(await result).toBe(1);
  });

  it('un saldo que no es número se rechaza con un mensaje claro', async () => {
    const result = service.balance('org-1', 'cli-1');
    http.expectOne(URL).flush({ success: true, body: { credit: 'mucho' } });

    await expect(result).rejects.toMatchObject({ code: 'UNKNOWN', message: 'La respuesta del servidor no tiene el formato esperado.' });
  });

  it('un cliente que no existe se informa con el mensaje de la consulta', async () => {
    const result = service.balance('org-1', 'cli-1');
    http.expectOne(URL).flush({ success: false, body: { message: 'CLIENT_NOT_FOUND', status: 404 } }, { status: 404, statusText: 'Not Found' });

    await expect(result).rejects.toMatchObject({ code: 'UNKNOWN', message: 'No fue posible consultar el cupo del cliente.' });
  });

  it('un token vencido (401) es UNAUTHORIZED', async () => {
    const result = service.balance('org-1', 'cli-1');
    http.expectOne(URL).flush({ ok: false }, { status: 401, statusText: 'Unauthorized' });

    await expect(result).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('sin servidor configurado no hace la llamada', async () => {
    environment.apiUrl = '';

    await expect(service.balance('org-1', 'cli-1')).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
  });
});

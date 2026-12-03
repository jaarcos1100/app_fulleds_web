import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { VehicleApiService } from './vehicle-api.service';

describe('VehicleApiService', () => {
  let api: VehicleApiService;
  let http: HttpTestingController;
  const url = () => `${environment.apiUrl}/station/vehicles/list/org-1`;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    api = TestBed.inject(VehicleApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('consulta por la placa y devuelve sus clientes', async () => {
    const result = api.clientsOfPlate('org-1', 'ABC123');
    const request = http.expectOne(req => req.url === url());
    expect(request.request.params.get('plaque')).toBe('ABC123');
    request.flush({
      success: true,
      body: { vehicles: [{ plaque: 'ABC123', clients: [{ _id: 'c1', names: 'Ana', last_name: 'Ruiz', nit: 123456 }, { names: 'sin id' }] }], total: 1 }
    });

    expect(await result).toEqual([{ id: 'c1', nit: '123456', name: 'Ana Ruiz' }]);
  });

  it('el servidor busca placas que contengan el texto: solo sirve la placa exacta', async () => {
    const result = api.clientsOfPlate('org-1', 'ABC123');
    http.expectOne(req => req.url === url()).flush({
      success: true,
      body: { vehicles: [{ plaque: 'ABC1234', clients: [{ _id: 'x', nit: 9 }] }, { plaque: 'ABC123', clients: [{ _id: 'c1', nit: 8, names: 'A' }] }] }
    });

    expect((await result).map(c => c.id)).toEqual(['c1']);
  });

  it('una placa que no está registrada no tiene clientes', async () => {
    const result = api.clientsOfPlate('org-1', 'ZZZ999');
    http.expectOne(req => req.url === url()).flush({ success: true, body: { vehicles: [], total: 0 } });
    expect(await result).toEqual([]);
  });

  it('sin respuesta del servidor lanza un error de red', async () => {
    const result = api.clientsOfPlate('org-1', 'ABC123');
    http.expectOne(req => req.url === url()).error(new ProgressEvent('error'), { status: 0 });
    await expect(result).rejects.toMatchObject({ code: 'NETWORK' });
  });
});

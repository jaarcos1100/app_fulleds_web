import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { rawBasketItem } from '../../../testing/basket-fixtures';
import { BasketApiService, mapBasketItems } from './basket-api.service';

const URL = 'http://api.test/station/canastilla/org-1/catalog';

describe('BasketApiService', () => {
  let service: BasketApiService;
  let http: HttpTestingController;
  const originalUrl = environment.apiUrl;

  beforeEach(() => {
    environment.apiUrl = 'http://api.test';
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(BasketApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    environment.apiUrl = originalUrl;
    http.verify();
  });

  it('hace GET a /station/canastilla/:idOrganization/catalog y devuelve los productos convertidos', async () => {
    const result = service.catalog('org-1');

    const request = http.expectOne(URL);
    expect(request.request.method).toBe('GET');
    request.flush({ success: true, body: { items: [rawBasketItem('i1', 'Agua', 2500, 4)] } });

    expect(await result).toEqual([{ id: 'i1', name: 'Agua', price: 2500, tax: 0, stock: 4, available: true }]);
  });

  it('codifica el id de la organización en la dirección', async () => {
    const result = service.catalog('a/b c');
    http.expectOne('http://api.test/station/canastilla/a%2Fb%20c/catalog').flush({ success: true, body: { items: [] } });
    expect(await result).toEqual([]);
  });

  it.each([
    ['sin cuerpo', { success: true }],
    ['sin lista de artículos', { success: true, body: {} }],
    ['con los artículos en otro formato', { success: true, body: { items: 'no es una lista' } }]
  ])('una respuesta %s se rechaza con un mensaje claro', async (_name, payload) => {
    const result = service.catalog('org-1');
    http.expectOne(URL).flush(payload);

    await expect(result).rejects.toMatchObject({ code: 'UNKNOWN', message: 'La respuesta del servidor no tiene el formato esperado.' });
  });

  it('un token vencido (401) es UNAUTHORIZED', async () => {
    const result = service.catalog('org-1');
    http.expectOne(URL).flush({ ok: false, err: { name: 'TokenExpiredError' } }, { status: 401, statusText: 'Unauthorized' });

    await expect(result).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('sin servidor configurado no hace la llamada', async () => {
    environment.apiUrl = '';

    await expect(service.catalog('org-1')).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
  });
});

describe('mapBasketItems', () => {
  it('un artículo sin existencias queda como agotado', () => {
    expect(mapBasketItems([rawBasketItem('i1', 'Agua', 2500, 0)])).toEqual([
      { id: 'i1', name: 'Agua', price: 2500, tax: 0, stock: 0, available: false }
    ]);
  });

  it('el valor llega como texto o número', () => {
    expect(mapBasketItems([rawBasketItem('i1', 'Agua', '3500.5')])[0].price).toBe(3500.5);
  });

  it('sin el dato de existencias no se limita la venta', () => {
    const [product] = mapBasketItems([{ _id: 'i1', product: { name: 'Agua' }, unit_value: 2500 }]);

    expect(product).toEqual({ id: 'i1', name: 'Agua', price: 2500, tax: 0, available: true });
  });

  it('descarta los artículos sin id, sin nombre o sin valor', () => {
    const items = [
      rawBasketItem('i1', 'Agua'),
      { ...rawBasketItem('i2', 'Sin id'), _id: undefined },
      rawBasketItem('i3', null),
      rawBasketItem('i4', '   '),
      rawBasketItem('i5', 'Sin valor', 0),
      rawBasketItem('i6', 'Valor nulo', null),
      rawBasketItem('i7', 'Valor raro', 'abc')
    ];

    expect(mapBasketItems(items).map(p => p.id)).toEqual(['i1']);
  });
});

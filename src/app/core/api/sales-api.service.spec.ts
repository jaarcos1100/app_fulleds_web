import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TimeoutError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { dianReason, mapInvoice, SalesApiService, toSaleError } from './sales-api.service';

const http = (status: number, body?: unknown) => new HttpErrorResponse({ status, error: body });

describe('toSaleError', () => {
  it.each([
    ['VEHICLE_NOT_FOUND', 404, 'la placa no está registrada para ese cliente'],
    ['ISLE_MISMATCH', 400, 'el turno abierto es de otra isla'],
    ['SHIFT_NOT_OPEN', 400, 'no hay un turno abierto en la isla'],
    ['SHIFT_NOT_FOUND', 404, 'el turno de la venta no existe en el servidor o es de otro usuario'],
    ['SHIFT_TOO_OLD', 400, 'el turno de la venta se cerró hace más de 72 horas'],
    ['SHIFT_CLIENT_ID_INVALID', 400, 'el identificador del turno no es válido'],
    ['ELECTRONIC_INVOICE_FAILED', 400, 'la DIAN no aceptó la factura electrónica']
  ])('el rechazo %s se explica en español y no se reintenta como si fuera un fallo de red', (code, status, text) => {
    const error = toSaleError(http(status, { success: false, body: { message: code, status } }));
    expect(error.code).toBe('SALE_REJECTED');
    expect(error.message).toBe(text);
  });

  it.each([
    ['ITEMS_INVALID', 'los productos de la venta no son válidos'],
    ['QUANTITY_INVALID', 'la cantidad de un producto no es válida'],
    ['ITEM_NOT_FOUND', 'el artículo ya no existe o no está disponible en la canastilla']
  ])('el rechazo de canastilla %s se explica en español', (code, text) => {
    expect(toSaleError(http(400, { success: false, body: { message: code } })).message).toBe(text);
  });

  it('cuando no alcanza el stock dice cuál artículo y cuánto queda', () => {
    const error = toSaleError(http(400, {
      success: false, body: { message: 'INSUFFICIENT_STOCK', detail: { item: 'i1', name: 'Agua 600ml', available: 3 } }
    }));

    expect(error.code).toBe('SALE_REJECTED');
    expect(error.message).toBe('no alcanza el stock de Agua 600ml (quedan 3)');
  });

  it('cupo al consumidor final se explica en español', () => {
    expect(toSaleError(http(400, { success: false, body: { message: 'CLIENT_FINAL_CONSUMER_QUOTA' } })).message)
      .toBe('al consumidor final solo se le vende en POS o factura electrónica, no a cupo ni a cupo libre');
  });

  it('cuando el cliente no tiene cupo suficiente dice cuánto tiene y cuánto vale la venta', () => {
    const error = toSaleError(http(400, {
      success: false, body: { message: 'NOT_ENOUGH_CREDIT', detail: { credit: 15000, total: 20000 } }
    }));

    expect(error.code).toBe('SALE_REJECTED');
    expect(error.message).toBe('el cliente no tiene cupo suficiente (cupo $15.000, venta $20.000)');
  });

  it('sin el detalle del cupo da el motivo general', () => {
    expect(toSaleError(http(400, { success: false, body: { message: 'NOT_ENOUGH_CREDIT' } })).message)
      .toBe('el cliente no tiene cupo suficiente');
  });

  it('sin el detalle del stock da el motivo general', () => {
    expect(toSaleError(http(400, { success: false, body: { message: 'INSUFFICIENT_STOCK' } })).message)
      .toBe('no alcanza el stock de la canastilla');
  });

  it('un rechazo desconocido muestra su código', () => {
    expect(toSaleError(http(400, { success: false, body: { message: 'ALGO_NUEVO' } })).message).toBe('el servidor la rechazó (ALGO_NUEVO)');
  });

  it('un error sin clasificar muestra lo que dijo el servidor y su código HTTP', () => {
    const error = toSaleError(http(400, { success: false, body: 'Sale validation failed: total is required' }));
    expect(error.code).toBe('UNKNOWN');
    expect(error.message).toBe('No fue posible enviar la venta (HTTP 400): Sale validation failed: total is required');
  });

  it('una página HTML de un intermediario se muestra sin etiquetas', () => {
    expect(toSaleError(http(403, '<html><body><h1>Acceso denegado</h1></body></html>')).message)
      .toBe('No fue posible enviar la venta (HTTP 403): Acceso denegado');
  });

  it('sin texto del servidor solo indica el código HTTP', () => {
    expect(toSaleError(http(404, null)).message).toBe('No fue posible enviar la venta (HTTP 404).');
  });

  it('sin red, tiempo agotado o error del servidor se conservan como reintentables', () => {
    expect(toSaleError(http(0)).code).toBe('NETWORK');
    expect(toSaleError(new TimeoutError()).code).toBe('NETWORK');
    expect(toSaleError(http(500, { success: false, body: 'boom' })).code).toBe('SERVER');
  });

  it('una sesión vencida (401) no es un rechazo de la venta', () => {
    expect(toSaleError(http(401, { ok: false })).code).toBe('UNAUTHORIZED');
  });
});

describe('rechazo de la factura electrónica', () => {
  it('muestra el motivo que dio la DIAN junto al mensaje', () => {
    const error = toSaleError(http(400, {
      success: false, body: { message: 'ELECTRONIC_INVOICE_FAILED', detail: { body: { errors: ['El correo del cliente no es válido'] } } }
    }));
    expect(error.message).toBe('la DIAN no aceptó la factura electrónica: El correo del cliente no es válido');
  });

  it('sin detalle deja solo el mensaje', () => {
    expect(toSaleError(http(400, { success: false, body: { message: 'ELECTRONIC_INVOICE_FAILED', detail: null } })).message)
      .toBe('la DIAN no aceptó la factura electrónica');
  });

  it.each([
    [{ message: 'Falta el NIT' }, 'Falta el NIT'],
    [{ error: { mensaje: 'Resolución vencida' } }, 'Resolución vencida'],
    ['texto plano', 'texto plano'],
    [{ nada: 1 }, ''],
    [null, '']
  ])('dianReason(%j) → "%s"', (detail, text) => {
    expect(dianReason(detail)).toBe(text);
  });
});

describe('mapInvoice', () => {
  it('junta el prefijo y el consecutivo, y conserva los enlaces', () => {
    expect(mapInvoice({ numeration: 15, sale_resolution_prefix: 'FE', url_pdf: 'p.pdf', url_xml: 'x.xml' }))
      .toEqual({ number: 'FE15', pdfUrl: 'p.pdf', xmlUrl: 'x.xml' });
  });

  it('trae el identificador público de la venta (idUuidQr) para el QR del recibo', () => {
    expect(mapInvoice({ numeration: 15, sale_resolution_prefix: 'FE', idUuidQr: '7f1c-uuid' }))
      .toEqual({ number: 'FE15', qrId: '7f1c-uuid' });
  });

  it('una venta a cupo usa su consecutivo', () => {
    expect(mapInvoice({ consecutive: 7 })).toEqual({ number: '7' });
  });

  it('usa el consecutivo de la resolución (el de la DIAN y del administrativo), no la numeración interna', () => {
    expect(mapInvoice({ numeration: 53, consecutive: 50, sale_resolution_prefix: 'P1FE' })).toEqual({ number: 'P1FE50' });
  });

  it('sin número no hay factura', () => {
    expect(mapInvoice({})).toBeUndefined();
    expect(mapInvoice(undefined)).toBeUndefined();
  });

  it('trae la resolución con que se numeró y los puntos de la venta con el saldo de la placa', () => {
    const resolution = { number: '18764000001', prefix: 'POS', range_initial: 1, range_final: 5000, valid_from: '2026-01-01', valid_until: '2027-01-01' };

    expect(mapInvoice({ numeration: 9, sale_resolution_prefix: 'POS', loyalty_points: 12 }, { accumulated_points: 512, resolution }))
      .toEqual({
        number: 'POS9',
        resolution: { number: '18764000001', prefix: 'POS', rangeInitial: 1, rangeFinal: 5000, validFrom: '2026-01-01', validUntil: '2027-01-01' },
        points: { sale: 12, accumulated: 512 }
      });
  });

  it('sin saldo de la placa (no ganó puntos o es un reintento) no lleva puntos; sin resolución (cupo) tampoco la lleva', () => {
    expect(mapInvoice({ consecutive: 7, loyalty_points: 12 }, { accumulated_points: null, resolution: null })).toEqual({ number: '7' });
    expect(mapInvoice({ numeration: 9, loyalty_points: 0 }, { accumulated_points: 500 })).toEqual({ number: '9' });
  });
});

describe('SalesApiService', () => {
  let service: SalesApiService;
  let httpMock: HttpTestingController;
  const originalUrl = environment.apiUrl;
  const basketBody = {
    client_sale_id: 'sale-2', type_sale: 'POS' as const, isle: 'isle-1', type_pay: 'EFECTIVO', plaque: 'ABC123',
    items: [{ item: '64b7f0a2c3d4e5f607182931', quantity: 2 }]
  };

  beforeEach(() => {
    environment.apiUrl = 'http://api.test';
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(SalesApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    environment.apiUrl = originalUrl;
    httpMock.verify();
  });

  it('la venta de canastilla va a /station/canastilla/:idOrganization/sales y devuelve la factura', async () => {
    const result = service.createBasketSale('org-1', basketBody);

    const request = httpMock.expectOne('http://api.test/station/canastilla/org-1/sales');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(basketBody);
    request.flush({
      success: true,
      body: {
        sale: { numeration: 9, sale_resolution_prefix: 'POS', loyalty_points: 3 }, bonus: null, accumulated_points: 40,
        resolution: { number: '1876', prefix: 'POS', range_initial: 1, range_final: 50, valid_from: '2026-01-01' }, date: '2026-11-10T08:00:00'
      }
    });

    expect(await result).toEqual({
      number: 'POS9',
      resolution: { number: '1876', prefix: 'POS', rangeInitial: 1, rangeFinal: 50, validFrom: '2026-01-01' },
      points: { sale: 3, accumulated: 40 }
    });
  });

  it('la venta de combustible sigue yendo a /station/sales/isle/:idOrganization', async () => {
    const result = service.createIsleSale('org-1', { ...basketBody, pump: 'p', hose: 'h', total_value: 1000 } as never);

    httpMock.expectOne('http://api.test/station/sales/isle/org-1').flush({ success: true, body: { sale: {} } });

    expect(await result).toBeUndefined();
  });

  it('si el servidor rechaza por stock, el error trae el artículo', async () => {
    const result = service.createBasketSale('org-1', basketBody);
    httpMock.expectOne('http://api.test/station/canastilla/org-1/sales').flush(
      { success: false, body: { message: 'INSUFFICIENT_STOCK', status: 400, detail: { name: 'Agua', available: 1 } } },
      { status: 400, statusText: 'Bad Request' });

    await expect(result).rejects.toMatchObject({ code: 'SALE_REJECTED', message: 'no alcanza el stock de Agua (quedan 1)' });
  });

  it('sin servidor configurado no hace la llamada', async () => {
    environment.apiUrl = '';

    await expect(service.createBasketSale('org-1', basketBody)).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
  });
});

import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { mapRestriction, RestrictionApiService } from './restriction-api.service';

const BASE = 'http://api.test/station/restriction/org-1/effective/cli-1';

describe('RestrictionApiService', () => {
  let service: RestrictionApiService;
  let http: HttpTestingController;
  const originalUrl = environment.apiUrl;

  beforeEach(() => {
    environment.apiUrl = 'http://api.test';
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(RestrictionApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    environment.apiUrl = originalUrl;
    http.verify();
  });

  it('consulta la restricción efectiva con la placa en mayúsculas', async () => {
    const result = service.effective('org-1', 'cli-1', ' abc123 ');
    const request = http.expectOne(`${BASE}/ABC123`);
    expect(request.request.method).toBe('GET');
    request.flush({ success: true, body: { restriction: { type_sold: 'cupo', is_cupo: true, require_print: true }, source: 'client' } });

    expect(await result).toEqual({ typeSold: 'cupo', isVale: false, isCupo: true, requirePrint: true });
  });

  it('sin placa no la agrega a la dirección', async () => {
    const result = service.effective('org-1', 'cli-1');
    http.expectOne(BASE).flush({ success: true, body: { restriction: { type_sold: 'none' } } });

    expect((await result).typeSold).toBe('none');
  });

  it('una respuesta sin restricción se rechaza con un mensaje claro', async () => {
    const result = service.effective('org-1', 'cli-1');
    http.expectOne(BASE).flush({ success: true, body: {} });

    await expect(result).rejects.toMatchObject({ code: 'UNKNOWN', message: 'La respuesta del servidor no tiene el formato esperado.' });
  });

  it('sin servidor configurado no hace la llamada', async () => {
    environment.apiUrl = '';
    await expect(service.effective('org-1', 'cli-1')).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
  });

  describe('listAll', () => {
    const ALL = 'http://api.test/station/restriction/org-1/all';

    it('descarga todas las restricciones y las convierte al formato de la app', async () => {
      const result = service.listAll('org-1');
      const request = http.expectOne(ALL);
      expect(request.request.method).toBe('GET');
      request.flush({
        success: true,
        body: {
          full: true,
          server_time: '2026-11-05T10:00:00.000Z',
          clients: [{ client: 'cli-1', restriction: { type_sold: 'fe', is_vale: true, vale_payment_method: 30 } }],
          vehicles: [{ vehicle: 'veh-1', plaque: ' abc123 ', restriction: { type_sold: 'cupo', is_cupo: true }, removed: false }]
        }
      });

      expect(await result).toEqual({
        full: true,
        serverTime: '2026-11-05T10:00:00.000Z',
        clients: [{ clientId: 'cli-1', restriction: { typeSold: 'fe', isVale: true, valePaymentMethod: 30, isCupo: false, requirePrint: false } }],
        vehicles: [{ plaque: 'ABC123', restriction: { typeSold: 'cupo', isVale: false, isCupo: true, requirePrint: false }, removed: false }]
      });
    });

    it('con `since` pide solo los cambios y respeta las placas que volvieron a heredar', async () => {
      const result = service.listAll('org-1', '2026-11-05T10:00:00.000Z');
      const request = http.expectOne(r => r.url === ALL);
      expect(request.request.params.get('since')).toBe('2026-11-05T10:00:00.000Z');
      request.flush({
        success: true,
        body: {
          full: false,
          server_time: '2026-11-05T11:00:00.000Z',
          clients: [],
          vehicles: [{ vehicle: 'veh-1', plaque: 'ABC123', restriction: { type_sold: 'none' }, removed: true }]
        }
      });

      const download = await result;
      expect(download.full).toBe(false);
      expect(download.vehicles[0]).toMatchObject({ plaque: 'ABC123', removed: true });
    });

    it('sin `since` no manda el parámetro', async () => {
      const result = service.listAll('org-1');
      const request = http.expectOne(ALL);
      expect(request.request.params.has('since')).toBe(false);
      request.flush({ success: true, body: { full: true, server_time: 'x', clients: [], vehicles: [] } });
      await result;
    });

    it('una respuesta sin el formato esperado se rechaza con un mensaje claro', async () => {
      const result = service.listAll('org-1');
      http.expectOne(ALL).flush({ success: true, body: { clients: [] } });

      await expect(result).rejects.toMatchObject({ code: 'UNKNOWN', message: 'La respuesta del servidor no tiene el formato esperado.' });
    });
  });
});

describe('mapRestriction', () => {
  it('un vale lleva su medio de pago', () => {
    expect(mapRestriction({ type_sold: 'fe', is_vale: true, vale_payment_method: 30 }))
      .toEqual({ typeSold: 'fe', isVale: true, valePaymentMethod: 30, isCupo: false, requirePrint: false });
  });

  it('un vale sin medio de pago no lo inventa', () => {
    expect(mapRestriction({ type_sold: 'fe', is_vale: true, vale_payment_method: null }).valePaymentMethod).toBeUndefined();
  });

  it('is_vale solo cuenta en fe e is_cupo solo en cupo; un tipo desconocido es none', () => {
    expect(mapRestriction({ type_sold: 'cupo', is_vale: true, is_cupo: true })).toMatchObject({ isVale: false, isCupo: true });
    expect(mapRestriction({ type_sold: 'fe', is_cupo: true })).toMatchObject({ isCupo: false });
    expect(mapRestriction({ type_sold: 'raro' }).typeSold).toBe('none');
  });
});

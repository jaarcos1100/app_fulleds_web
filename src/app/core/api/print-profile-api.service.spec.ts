import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { mapPrintProfile, mapResolution, PrintProfileApiService, RawPrintProfile } from './print-profile-api.service';

const raw: RawPrintProfile = {
  station: { name: 'Estación Norte', nit: '900123456-7', address: 'Calle 1 # 2-3', location: 'Bogotá - Cundinamarca', phone: '', email: 'eds@x.co' },
  resolutions: {
    pos: { number: '18764000001', prefix: 'POS', range_initial: 1, range_final: 5000, valid_from: '2026-01-01', valid_until: '2027-01-01' },
    fe: null
  },
  bonus: {
    has_print_fuel: true,
    fuel_print_rules: [{ title: '', amount: 20000, copies: 1 }, { title: 'BONO CAFE', amount: 50000, copies: 2 }],
    has_print_POS: true,
    value_fidelity_POS: 30000
  }
};

describe('mapResolution', () => {
  it('pasa la resolución del backend a la del recibo', () => {
    expect(mapResolution(raw.resolutions!.pos)).toEqual({
      number: '18764000001', prefix: 'POS', rangeInitial: 1, rangeFinal: 5000, validFrom: '2026-01-01', validUntil: '2027-01-01'
    });
  });

  it('sin resolución o sin lo que imprime el recibo no hay resolución', () => {
    expect(mapResolution(null)).toBeUndefined();
    expect(mapResolution(undefined)).toBeUndefined();
    expect(mapResolution({ number: '1', prefix: 'POS', range_initial: 1, valid_from: '2026-01-01' })).toBeUndefined();
    expect(mapResolution({ number: '', prefix: 'POS', range_initial: 1, range_final: 2, valid_from: '2026-01-01' })).toBeUndefined();
  });
});

describe('mapPrintProfile', () => {
  it('arma los datos de impresión: estación sin campos vacíos, resoluciones que haya y bono', () => {
    expect(mapPrintProfile(raw)).toEqual({
      station: { name: 'Estación Norte', nit: '900123456-7', location: 'Bogotá - Cundinamarca', address: 'Calle 1 # 2-3', email: 'eds@x.co' },
      resolutions: { pos: { number: '18764000001', prefix: 'POS', rangeInitial: 1, rangeFinal: 5000, validFrom: '2026-01-01', validUntil: '2027-01-01' } },
      bonus: {
        fuel: { enabled: true, rules: [{ title: '', amount: 20000, copies: 1 }, { title: 'BONO CAFE', amount: 50000, copies: 2 }] },
        basket: { enabled: true, value: 30000 }
      }
    });
  });

  it('sin configuración del bono queda apagado', () => {
    expect(mapPrintProfile({ station: { name: 'X' } }).bonus).toEqual({
      fuel: { enabled: false, rules: [] }, basket: { enabled: false, value: 0 }
    });
  });
});

describe('PrintProfileApiService', () => {
  let service: PrintProfileApiService;
  let httpMock: HttpTestingController;
  const originalUrl = environment.apiUrl;

  beforeEach(() => {
    environment.apiUrl = 'http://api.test';
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(PrintProfileApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    environment.apiUrl = originalUrl;
    httpMock.verify();
  });

  it('pide GET /station/print-profile/:idOrganization', async () => {
    const result = service.get('org-1');

    const request = httpMock.expectOne('http://api.test/station/print-profile/org-1');
    expect(request.request.method).toBe('GET');
    request.flush({ success: true, body: raw });

    expect((await result).station.name).toBe('Estación Norte');
  });

  it('una respuesta sin estación es un error', async () => {
    const result = service.get('org-1');
    httpMock.expectOne('http://api.test/station/print-profile/org-1').flush({ success: true, body: {} });

    await expect(result).rejects.toMatchObject({ code: 'UNKNOWN' });
  });
});

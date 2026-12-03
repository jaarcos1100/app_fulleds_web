import { TestBed } from '@angular/core/testing';
import { SAMPLE_BASKET } from '../../../testing/basket-fixtures';
import { ApiError } from '../api/api-error';
import { BasketApiService } from '../api/basket-api.service';
import { BASKET_STORE } from '../db/basket-store';
import { BasketSnapshot } from '../models';
import { AuthService } from './auth.service';
import { BasketCatalogService } from './basket-catalog.service';
import { NetworkService } from './network.service';

describe('BasketCatalogService', () => {
  let service: BasketCatalogService;
  let network: NetworkService;
  const api = { catalog: vi.fn() };
  const store = { load: vi.fn(), save: vi.fn() };
  let session: { organizationId?: string } | null;

  const savedSnapshot = (): BasketSnapshot => ({
    organizationId: 'org-1', products: SAMPLE_BASKET, fetchedAt: new Date(2026, 9, 26, 8, 30).getTime()
  });

  beforeEach(() => {
    api.catalog.mockReset().mockResolvedValue(SAMPLE_BASKET);
    store.load.mockReset().mockResolvedValue(null);
    store.save.mockReset().mockResolvedValue(undefined);
    session = { organizationId: 'org-1' };
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      providers: [
        { provide: BasketApiService, useValue: api },
        { provide: BASKET_STORE, useValue: store },
        { provide: AuthService, useValue: { session: () => session } }
      ]
    });
    network = TestBed.inject(NetworkService);
    network.set(true);
    service = TestBed.inject(BasketCatalogService);
  });

  afterEach(() => vi.restoreAllMocks());

  describe('con conexión', () => {
    it('descarga el catálogo de la organización y lo guarda en el dispositivo', async () => {
      await service.load();

      expect(api.catalog).toHaveBeenCalledWith('org-1');
      expect(service.products()).toEqual(SAMPLE_BASKET);
      expect(store.save).toHaveBeenCalledWith({ organizationId: 'org-1', products: SAMPLE_BASKET, fetchedAt: expect.any(Number) });
      expect(service.error()).toBe('');
      expect(service.notice()).toBe('');
      expect(service.loading()).toBe(false);
    });

    it('si la canastilla no tiene productos, lo avisa y reemplaza lo guardado', async () => {
      api.catalog.mockResolvedValue([]);

      await service.load();

      expect(service.products()).toEqual([]);
      expect(service.error()).toBe('Tu canastilla aún no tiene productos. Créalos en FullSuit.');
      expect(store.save).toHaveBeenCalledWith(expect.objectContaining({ products: [] }));
    });

    it('si no se puede guardar en el dispositivo, igual muestra los productos', async () => {
      store.save.mockRejectedValue(new Error('disco lleno'));

      await service.load();

      expect(service.products()).toEqual(SAMPLE_BASKET);
      expect(service.error()).toBe('');
      expect(console.warn).toHaveBeenCalled();
    });

    it('si ya hay una carga en curso no hace otra', async () => {
      await Promise.all([service.load(), service.load()]);

      expect(api.catalog).toHaveBeenCalledTimes(1);
    });

    it('sin organización en la sesión explica qué hacer', async () => {
      session = { };

      await service.load();

      expect(api.catalog).not.toHaveBeenCalled();
      expect(service.error()).toContain('no tiene una organización');
    });
  });

  describe('sin conexión', () => {
    beforeEach(() => network.set(false));

    it('muestra la canastilla guardada con un aviso y su fecha, sin llamar al servidor', async () => {
      store.load.mockResolvedValue(savedSnapshot());

      await service.load();

      expect(api.catalog).not.toHaveBeenCalled();
      expect(service.products()).toEqual(SAMPLE_BASKET);
      expect(service.error()).toBe('');
      expect(service.notice()).toMatch(/^Sin conexión\. Mostrando la canastilla guardada \(actualizada el .+\)\.$/);
    });

    it('sin canastilla guardada muestra un error', async () => {
      await service.load();

      expect(service.products()).toEqual([]);
      expect(service.error()).toBe('Sin conexión, y no hay canastilla guardada en este equipo.');
    });

    it('si no se puede leer lo guardado, lo trata como que no hay', async () => {
      store.load.mockRejectedValue(new Error('base dañada'));

      await service.load();

      expect(service.error()).toBe('Sin conexión, y no hay canastilla guardada en este equipo.');
      expect(console.warn).toHaveBeenCalled();
    });
  });

  describe('con red pero el servidor falla', () => {
    it('sin llegar al servidor muestra lo guardado', async () => {
      api.catalog.mockRejectedValue(new ApiError('NETWORK'));
      store.load.mockResolvedValue(savedSnapshot());

      await service.load();

      expect(service.products()).toEqual(SAMPLE_BASKET);
      expect(service.notice()).toMatch(/^No se pudo conectar con el servidor\. Mostrando la canastilla guardada/);
    });

    it('si el servidor rechaza y no hay nada guardado, muestra el motivo', async () => {
      api.catalog.mockRejectedValue(new ApiError('FORBIDDEN'));

      await service.load();

      expect(service.products()).toEqual([]);
      expect(service.error()).toBe('No tienes acceso a esta organización, y no hay canastilla guardada en este equipo.');
    });
  });
});

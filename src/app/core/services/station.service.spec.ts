import { TestBed } from '@angular/core/testing';
import { rawHose, rawIsle, rawPump, sampleIsles } from '../../../testing/station-fixtures';
import { ApiError } from '../api/api-error';
import { StationApiService, StationListResponse } from '../api/station-api.service';
import { mapIslands } from '../api/station-mapper';
import { STATION_STORE } from '../db/station-store';
import { StationSnapshot } from '../models';
import { AuthService } from './auth.service';
import { NetworkService } from './network.service';
import { StationService } from './station.service';

describe('StationService', () => {
  let service: StationService;
  let network: NetworkService;
  const api = { list: vi.fn() };
  const store = { load: vi.fn(), save: vi.fn() };
  let session: { organizationId?: string } | null;

  const savedSnapshot = (): StationSnapshot => ({
    organizationId: 'org-1', islands: mapIslands(sampleIsles()), fetchedAt: new Date(2026, 9, 26, 8, 30).getTime()
  });

  beforeEach(() => {
    api.list.mockReset().mockResolvedValue({ isles: sampleIsles() } satisfies StationListResponse);
    store.load.mockReset().mockResolvedValue(null);
    store.save.mockReset().mockResolvedValue(undefined);
    session = { organizationId: 'org-1' };
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      providers: [
        { provide: StationApiService, useValue: api },
        { provide: STATION_STORE, useValue: store },
        { provide: AuthService, useValue: { session: () => session } }
      ]
    });
    network = TestBed.inject(NetworkService);
    network.set(true);
    service = TestBed.inject(StationService);
  });

  afterEach(() => vi.restoreAllMocks());

  describe('con conexión', () => {
    it('descarga las islas de la organización, las convierte y las guarda en el dispositivo', async () => {
      await service.load();

      expect(api.list).toHaveBeenCalledWith('org-1');
      expect(service.islands()).toEqual(mapIslands(sampleIsles()));
      expect(store.save).toHaveBeenCalledWith({
        organizationId: 'org-1', islands: mapIslands(sampleIsles()), fetchedAt: expect.any(Number)
      });
      expect(service.error()).toBe('');
      expect(service.notice()).toBe('');
      expect(service.loading()).toBe(false);
    });

    it('si el servidor dice que no hay islas, lo avisa y reemplaza lo guardado (queda vacío)', async () => {
      api.list.mockResolvedValue({ isles: [] });

      await service.load();

      expect(service.islands()).toEqual([]);
      expect(service.error()).toBe('Tu estación aún no tiene islas. Créalas en FullSuit.');
      expect(store.save).toHaveBeenCalledWith(expect.objectContaining({ islands: [] }));
    });

    it('si hay islas pero ninguna tiene mangueras configuradas, explica qué falta', async () => {
      api.list.mockResolvedValue({ isles: [rawIsle(1, 'I', [rawPump(1, [[rawHose(null, null)], []])])] });

      await service.load();

      expect(service.islands()).toEqual([]);
      expect(service.error()).toContain('ninguna tiene mangueras configuradas');
    });

    it('si no se pueden guardar en el dispositivo, igual muestra las islas', async () => {
      store.save.mockRejectedValue(new Error('disco lleno'));

      await service.load();

      expect(service.islands()).toHaveLength(1);
      expect(service.error()).toBe('');
      expect(console.warn).toHaveBeenCalled();
    });

    it('recargar borra los avisos y errores anteriores', async () => {
      network.set(false);
      store.load.mockResolvedValue(savedSnapshot());
      await service.load();
      expect(service.notice()).not.toBe('');

      network.set(true);
      await service.load();

      expect(service.notice()).toBe('');
      expect(service.error()).toBe('');
    });
  });

  describe('sin conexión', () => {
    beforeEach(() => network.set(false));

    it('muestra las islas guardadas con un aviso y su fecha, sin llamar al servidor', async () => {
      store.load.mockResolvedValue(savedSnapshot());

      await service.load();

      expect(api.list).not.toHaveBeenCalled();
      expect(store.load).toHaveBeenCalledWith('org-1');
      expect(service.islands()).toEqual(savedSnapshot().islands);
      expect(service.error()).toBe('');
      expect(service.notice()).toMatch(/^Sin conexión\. Mostrando las islas guardadas \(actualizadas el .+\)\.$/);
    });

    it('sin islas guardadas muestra un error', async () => {
      await service.load();

      expect(service.islands()).toEqual([]);
      expect(service.error()).toBe('Sin conexión, y no hay islas guardadas en este equipo.');
    });

    it('unas islas guardadas vacías cuentan como no haber nada guardado', async () => {
      store.load.mockResolvedValue({ ...savedSnapshot(), islands: [] });

      await service.load();

      expect(service.error()).toBe('Sin conexión, y no hay islas guardadas en este equipo.');
    });

    it('si no se pueden leer las islas guardadas, lo trata como que no hay', async () => {
      store.load.mockRejectedValue(new Error('base dañada'));

      await service.load();

      expect(service.error()).toBe('Sin conexión, y no hay islas guardadas en este equipo.');
      expect(console.warn).toHaveBeenCalled();
    });
  });

  describe('con red pero el servidor falla', () => {
    it('si no responde, usa las islas guardadas y lo dice', async () => {
      api.list.mockRejectedValue(new ApiError('NETWORK'));
      store.load.mockResolvedValue(savedSnapshot());

      await service.load();

      expect(service.islands()).toHaveLength(1);
      expect(service.notice()).toMatch(/^No se pudo conectar con el servidor\. Mostrando las islas guardadas/);
    });

    it('si responde con un error (por ejemplo, token vencido), usa las guardadas y muestra el motivo', async () => {
      api.list.mockRejectedValue(new ApiError('UNAUTHORIZED'));
      store.load.mockResolvedValue(savedSnapshot());

      await service.load();

      expect(service.islands()).toHaveLength(1);
      expect(service.notice()).toContain('Tu sesión venció');
      expect(service.notice()).toContain('Mostrando las islas guardadas');
    });

    it('sin islas guardadas muestra el motivo como error', async () => {
      api.list.mockRejectedValue(new ApiError('FORBIDDEN'));

      await service.load();

      expect(service.islands()).toEqual([]);
      expect(service.error()).toBe('No tienes acceso a esta organización, y no hay islas guardadas en este equipo.');
    });

    it('un error que no es de la API se muestra con el mensaje genérico de las islas', async () => {
      api.list.mockRejectedValue(new Error('algo raro'));

      await service.load();

      expect(service.error()).toBe('No fue posible cargar las islas, y no hay islas guardadas en este equipo.');
    });
  });

  it('sin organización en la sesión no llama al servidor y pide iniciar sesión de nuevo', async () => {
    session = { organizationId: undefined };

    await service.load();

    expect(api.list).not.toHaveBeenCalled();
    expect(service.error()).toContain('no tiene una organización asignada');
    expect(service.loading()).toBe(false);
  });

  it('sin sesión tampoco llama al servidor', async () => {
    session = null;
    await service.load();
    expect(api.list).not.toHaveBeenCalled();
    expect(service.error()).not.toBe('');
  });

  describe('carga en curso', () => {
    it('mientras carga, loading es verdadero', async () => {
      let finish: (value: StationListResponse) => void = () => undefined;
      api.list.mockReturnValue(new Promise<StationListResponse>(resolve => { finish = resolve; }));

      const loading = service.load();
      expect(service.loading()).toBe(true);

      finish({ isles: [] });
      await loading;
      expect(service.loading()).toBe(false);
    });

    it('no lanza una segunda descarga mientras hay una en curso', async () => {
      let finish: (value: StationListResponse) => void = () => undefined;
      api.list.mockReturnValue(new Promise<StationListResponse>(resolve => { finish = resolve; }));

      const first = service.load();
      await service.load();

      expect(api.list).toHaveBeenCalledTimes(1);
      finish({ isles: sampleIsles() });
      await first;
    });
  });
});

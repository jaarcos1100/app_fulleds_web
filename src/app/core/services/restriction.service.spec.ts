import { TestBed } from '@angular/core/testing';
import { RestrictionApiService, RestrictionDownload, SaleRestriction } from '../api/restriction-api.service';
import { NetworkService } from './network.service';
import { RestrictionService } from './restriction.service';

const none: SaleRestriction = { typeSold: 'none', isVale: false, isCupo: false, requirePrint: false };
const fe: SaleRestriction = { ...none, typeSold: 'fe' };
const cupo: SaleRestriction = { ...none, typeSold: 'cupo' };

const download = (patch: Partial<RestrictionDownload> = {}): RestrictionDownload =>
  ({ full: true, serverTime: '2026-11-05T10:00:00.000Z', clients: [], vehicles: [], ...patch });

describe('RestrictionService', () => {
  const api = { effective: vi.fn(), listAll: vi.fn() };
  let service: RestrictionService;
  let network: NetworkService;

  beforeEach(() => {
    localStorage.clear();
    api.effective.mockReset().mockResolvedValue(none);
    api.listAll.mockReset().mockResolvedValue(download());
    TestBed.configureTestingModule({ providers: [{ provide: RestrictionApiService, useValue: api }] });
    network = TestBed.inject(NetworkService);
    network.set(true);
    service = TestBed.inject(RestrictionService);
  });

  describe('sin descarga completa', () => {
    it('no sabe la restricción de algo que nunca se consultó', () => {
      expect(service.cached('org-1', 'cli-1', 'ABC123')).toBeUndefined();
    });

    it('con conexión consulta al servidor y lo anota para cuando no haya conexión', async () => {
      api.effective.mockResolvedValue(fe);

      expect(await service.effective('org-1', 'cli-1', 'abc123')).toEqual(fe);
      expect(api.effective).toHaveBeenCalledWith('org-1', 'cli-1', 'abc123');

      network.set(false);
      expect(await service.effective('org-1', 'cli-1', 'ABC123')).toEqual(fe);
      expect(await service.effective('org-1', 'cli-1', 'OTRA11')).toBeUndefined();
    });

    it('si la consulta falla usa lo anotado, y si no hay nada devuelve undefined', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      api.effective.mockResolvedValueOnce(cupo).mockRejectedValue(new Error('sin respuesta'));

      await service.effective('org-1', 'cli-1', 'ABC123');
      expect(await service.effective('org-1', 'cli-1', 'ABC123')).toEqual(cupo);
      expect(await service.effective('org-1', 'cli-2', 'ABC123')).toBeUndefined();
    });
  });

  describe('descarga masiva', () => {
    it('sin conexión no descarga nada', async () => {
      network.set(false);
      await service.sync('org-1');
      expect(api.listAll).not.toHaveBeenCalled();
    });

    it('la primera vez es completa; con ella quien no aparece no tiene restricción', async () => {
      api.listAll.mockResolvedValue(download({
        clients: [{ clientId: 'cli-1', restriction: fe }],
        vehicles: [{ plaque: 'PLA111', restriction: cupo, removed: false }]
      }));

      await service.sync('org-1');

      expect(api.listAll).toHaveBeenCalledWith('org-1', undefined);
      network.set(false);
      expect(await service.effective('org-1', 'cli-1', 'ABC123')).toEqual(fe);
      expect(await service.effective('org-1', 'cli-1', 'pla111')).toEqual(cupo); // la placa prevalece sobre el cliente
      expect(await service.effective('org-1', 'cli-2', 'ABC123')).toEqual(none);
      expect(await service.effective('org-1', 'cli-2')).toEqual(none);
    });

    it('la siguiente pide solo los cambios desde la hora del servidor de la anterior', async () => {
      await service.sync('org-1');
      api.listAll.mockResolvedValue(download({ full: false, serverTime: '2026-11-05T11:00:00.000Z' }));

      await service.sync('org-1');

      expect(api.listAll).toHaveBeenLastCalledWith('org-1', '2026-11-05T10:00:00.000Z');
    });

    it('al pedirlo expresamente (abrir sesión o turno) vuelve a bajar todo', async () => {
      await service.sync('org-1');
      await service.sync('org-1', true);

      expect(api.listAll).toHaveBeenLastCalledWith('org-1', undefined);
    });

    it('los cambios se suman: un cliente nuevo y una placa que vuelve a heredar', async () => {
      api.listAll.mockResolvedValue(download({
        clients: [{ clientId: 'cli-1', restriction: fe }],
        vehicles: [{ plaque: 'ABC123', restriction: cupo, removed: false }]
      }));
      await service.sync('org-1');
      api.listAll.mockResolvedValue(download({
        full: false,
        clients: [{ clientId: 'cli-2', restriction: cupo }],
        vehicles: [{ plaque: 'ABC123', restriction: none, removed: true }]
      }));

      await service.sync('org-1');

      network.set(false);
      expect(await service.effective('org-1', 'cli-1', 'ABC123')).toEqual(fe); // la placa volvió a heredar la del cliente
      expect(await service.effective('org-1', 'cli-2')).toEqual(cupo);
    });

    it('una descarga completa borra lo que el servidor ya no tiene', async () => {
      api.listAll.mockResolvedValue(download({ clients: [{ clientId: 'cli-1', restriction: fe }] }));
      await service.sync('org-1');
      api.listAll.mockResolvedValue(download());

      await service.sync('org-1', true);

      network.set(false);
      expect(await service.effective('org-1', 'cli-1')).toEqual(none);
    });

    it('si falla, deja lo que había y no lanza', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      api.listAll.mockResolvedValue(download({ clients: [{ clientId: 'cli-1', restriction: fe }] }));
      await service.sync('org-1');
      api.listAll.mockRejectedValue(new Error('sin respuesta'));

      await expect(service.sync('org-1', true)).resolves.toBeUndefined();

      network.set(false);
      expect(await service.effective('org-1', 'cli-1')).toEqual(fe);
    });

    it('una descarga de cambios sin una completa previa no da por completo el equipo', async () => {
      api.listAll.mockResolvedValue(download({ full: false, clients: [{ clientId: 'cli-1', restriction: fe }] }));

      await service.sync('org-1');

      network.set(false);
      expect(await service.effective('org-1', 'cli-1')).toEqual(fe);
      expect(await service.effective('org-1', 'cli-2')).toBeUndefined();
    });

    it('las restricciones de una organización no se mezclan con las de otra', async () => {
      api.listAll.mockResolvedValue(download({ clients: [{ clientId: 'cli-1', restriction: fe }] }));
      await service.sync('org-1');

      network.set(false);
      expect(await service.effective('org-2', 'cli-1')).toBeUndefined();
    });
  });
});

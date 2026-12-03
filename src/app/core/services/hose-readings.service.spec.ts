import { TestBed } from '@angular/core/testing';
import { ModalController } from '@ionic/angular';
import { fakeModal } from '../../../testing/component-test';
import { ShiftApiService } from '../api/shift-api.service';
import { Island } from '../models';
import { AuthService } from './auth.service';
import { HoseReadingsService } from './hose-readings.service';
import { NetworkService } from './network.service';
import { ShiftService } from './shift.service';

const diesel = { id: 121, key: 'h-121', product: 'DIESEL', fuel: 'diesel' as const, price: 10000 };
const gasoline = { id: 122, key: 'h-122', product: 'GASOLINA', fuel: 'gasolina' as const, price: 15000 };
const island: Island = {
  id: 1, key: 'isle-1', name: 'Isla 1', info: '',
  pumps: [{ id: 100, name: 'Surtidor_1', sides: [[diesel], [gasoline]] }]
};

describe('HoseReadingsService', () => {
  const modal = { create: vi.fn(), dismiss: vi.fn() };
  const api = { open: vi.fn(), close: vi.fn() };
  let readings: HoseReadingsService;
  let shifts: ShiftService;
  let auth: AuthService;

  const answer = (role: string, data?: unknown) => modal.create.mockResolvedValue(fakeModal(role, data));
  const shown = () => modal.create.mock.calls[0][0].componentProps as { mode: string; rows: Record<string, unknown>[] };

  beforeEach(() => {
    localStorage.clear();
    modal.create.mockReset();
    api.open.mockReset().mockResolvedValue({ _id: 'srv-1' });
    api.close.mockReset().mockResolvedValue(undefined);
    TestBed.configureTestingModule({
      providers: [{ provide: ModalController, useValue: modal }, { provide: ShiftApiService, useValue: api }]
    });
    TestBed.inject(NetworkService).set(true);
    auth = TestBed.inject(AuthService);
    auth.session.set({ email: 'ana@x.co', name: 'Ana', token: 't', organizationId: 'org-1' });
    shifts = TestBed.inject(ShiftService);
    readings = TestBed.inject(HoseReadingsService);
  });

  describe('al abrir el turno', () => {
    it('pide una lectura por cada manguera de la isla y devuelve lo que se digitó', async () => {
      answer('confirm', [{ hoseId: 121, hoseKey: 'h-121', value: 1500 }, { hoseId: 122, hoseKey: 'h-122', value: 800.5 }]);

      const result = await readings.askInitial(island);

      expect(shown().mode).toBe('open');
      expect(shown().rows.map(row => row['hoseId'])).toEqual([121, 122]);
      expect(shown().rows[0]).toMatchObject({ hoseKey: 'h-121', label: 'Surtidor_1 · Lado 1 · DIESEL · Manguera 121' });
      expect(result).toEqual([
        { hoseId: 121, hoseKey: 'h-121', initial: 1500 },
        { hoseId: 122, hoseKey: 'h-122', initial: 800.5 }
      ]);
    });

    it('no sugiere ni compara con lo que marcó cada manguera al cerrar el turno anterior', async () => {
      await shifts.open(island, [{ hoseId: 121, hoseKey: 'h-121', initial: 1000 }]);
      shifts.closeCurrent({ 121: 1050 });
      answer('cancel');

      await readings.askInitial(island);

      expect(shown().rows[0]['previous']).toBeUndefined();
      expect(shown().rows[1]['previous']).toBeUndefined();
    });

    it('si el islero cancela devuelve undefined', async () => {
      answer('cancel');
      expect(await readings.askInitial(island)).toBeUndefined();
    });

    it('si ya hay un turno abierto en la isla no pregunta (se retoma el que quedó)', async () => {
      await shifts.open(island);

      expect(await readings.askInitial(island)).toEqual([]);
      expect(modal.create).not.toHaveBeenCalled();
    });

    it('una isla sin mangueras no pregunta', async () => {
      expect(await readings.askInitial({ ...island, pumps: [] })).toEqual([]);
      expect(modal.create).not.toHaveBeenCalled();
    });
  });

  describe('al cerrar el turno', () => {
    it('un turno sin lecturas iniciales no pregunta nada', async () => {
      await shifts.open(island);

      expect(await readings.askFinal()).toEqual({});
      expect(modal.create).not.toHaveBeenCalled();
    });

    it('muestra la lectura inicial de cada manguera (para validar la final) y devuelve las lecturas finales', async () => {
      auth.selectIsland(island);
      await shifts.open(island, [
        { hoseId: 121, hoseKey: 'h-121', initial: 1000 },
        { hoseId: 122, hoseKey: 'h-122', initial: 500 }
      ]);
      answer('confirm', [{ hoseId: 121, hoseKey: 'h-121', value: 1003 }, { hoseId: 122, hoseKey: 'h-122', value: 500 }]);

      const finals = await readings.askFinal();

      expect(shown().mode).toBe('close');
      expect(shown().rows).toMatchObject([
        {
          hoseId: 121, hoseKey: 'h-121', label: 'Surtidor_1 · Lado 1 · DIESEL · Manguera 121',
          pumpId: 100, pumpName: 'Surtidor_1', side: 0, product: 'DIESEL', fuel: 'diesel', previous: 1000
        },
        {
          hoseId: 122, hoseKey: 'h-122', label: 'Surtidor_1 · Lado 2 · GASOLINA · Manguera 122',
          pumpId: 100, pumpName: 'Surtidor_1', side: 1, product: 'GASOLINA', fuel: 'gasolina', previous: 500
        }
      ]);
      expect(finals).toEqual({ 121: 1003, 122: 500 });
    });

    it('si el islero cancela devuelve undefined', async () => {
      await shifts.open(island, [{ hoseId: 121, hoseKey: 'h-121', initial: 1000 }]);
      answer('cancel');

      expect(await readings.askFinal()).toBeUndefined();
    });
  });
});

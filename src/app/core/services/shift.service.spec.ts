import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ApiError } from '../api/api-error';
import { ShiftApiService } from '../api/shift-api.service';
import { Island, Shift } from '../models';
import { AuthService } from './auth.service';
import { DevicePrinterService } from './device-printer.service';
import { NetworkService } from './network.service';
import { OPEN_NEEDS_CONNECTION, ShiftService } from './shift.service';

const island = (id: number, key?: string): Island => ({ id, key, name: `Isla ${id}`, info: '', pumps: [] });

describe('ShiftService', () => {
  const api = { open: vi.fn(), close: vi.fn() };
  const printer = { hasPrinter: signal(false), printShiftClosure: vi.fn() };
  let shifts: ShiftService;
  let network: NetworkService;
  let auth: AuthService;

  const login = (email = 'ana@x.co') =>
    auth.session.set({ email, name: 'Ana', token: 't', organizationId: 'org-1' });
  const stored = (): Shift[] => JSON.parse(localStorage.getItem('eds.shifts') ?? '[]');
  /** Un turno que quedó solo en el equipo: se abrió sin conexión antes de que abrir un turno exigiera internet. */
  const localShift = (islandId: number, key: string, changes: Partial<Shift> = {}): Shift => {
    const shift: Shift = {
      clientId: `local-${islandId}`, email: 'ana@x.co', organizationId: 'org-1', islandId, islandKey: key,
      islandName: `Isla ${islandId}`, openedAt: Date.now(), ...changes
    };
    shifts['update'](list => [...list, shift]);
    return shift;
  };

  beforeEach(() => {
    localStorage.clear();
    api.open.mockReset().mockImplementation(async () => ({ _id: 'srv-1' }));
    api.close.mockReset().mockResolvedValue({});
    printer.hasPrinter.set(false);
    printer.printShiftClosure.mockReset().mockResolvedValue({ status: 'printed' });
    TestBed.configureTestingModule({
      providers: [{ provide: ShiftApiService, useValue: api }, { provide: DevicePrinterService, useValue: printer }]
    });
    network = TestBed.inject(NetworkService);
    network.set(true);
    auth = TestBed.inject(AuthService);
    shifts = TestBed.inject(ShiftService);
    login();
  });

  describe('abrir', () => {
    it('con conexión lo registra en el servidor con un identificador propio', async () => {
      expect(await shifts.open(island(1, 'isle-1'))).toBe(true);

      expect(api.open).toHaveBeenCalledWith('org-1', 'isle-1', expect.any(String));
      expect(shifts.current()).toMatchObject({ islandId: 1, serverId: 'srv-1' });
      expect(stored()).toHaveLength(1);
    });

    it('el turno abierto sigue ahí al reiniciar la app (se carga con init)', async () => {
      await shifts.open(island(1, 'isle-1'));

      const reloaded = TestBed.runInInjectionContext(() => new ShiftService());
      expect(reloaded.current()).toBeUndefined(); // hasta que se carga lo guardado
      await reloaded.init();

      expect(reloaded.current()).toMatchObject({ islandId: 1, serverId: 'srv-1' });
    });

    it('sin conexión no se puede abrir un turno nuevo: no se llama al servidor ni se guarda nada', async () => {
      network.set(false);

      await expect(shifts.open(island(1, 'isle-1'))).rejects.toMatchObject({ code: 'NETWORK', message: OPEN_NEEDS_CONNECTION });

      expect(api.open).not.toHaveBeenCalled();
      expect(shifts.current()).toBeUndefined();
      expect(stored()).toEqual([]);
    });

    it('si el servidor no responde, el turno nuevo no se abre', async () => {
      api.open.mockRejectedValue(new ApiError('NETWORK'));

      await expect(shifts.open(island(1, 'isle-1'))).rejects.toMatchObject({ code: 'NETWORK', message: OPEN_NEEDS_CONNECTION });

      expect(shifts.current()).toBeUndefined();
      expect(stored()).toEqual([]);
    });

    it('si el servidor falla, lo dice y tampoco abre el turno', async () => {
      api.open.mockRejectedValue(new ApiError('SERVER'));

      await expect(shifts.open(island(1, 'isle-1'))).rejects.toMatchObject({ code: 'SERVER' });

      expect(shifts.current()).toBeUndefined();
    });

    it('necesitaConexión: solo para un turno nuevo en una isla del servidor y sin internet', async () => {
      const isle = island(1, 'isle-1');
      expect(shifts.needsConnection(isle)).toBe(false);

      network.set(false);
      expect(shifts.needsConnection(isle)).toBe(true);
      expect(shifts.needsConnection(island(2))).toBe(false); // isla de ejemplo: no existe en el servidor

      network.set(true);
      await shifts.open(isle);
      network.set(false);
      expect(shifts.needsConnection(isle)).toBe(false); // ya hay un turno abierto: se continúa
    });

    it('si el servidor la rechaza (isla ocupada) lanza el error y no deja turno', async () => {
      api.open.mockRejectedValue(new ApiError('ISLE_BUSY'));

      await expect(shifts.open(island(1, 'isle-1'))).rejects.toMatchObject({ code: 'ISLE_BUSY' });

      expect(shifts.current()).toBeUndefined();
      expect(stored()).toEqual([]);
    });

    it('con la sesión vencida lanza el error en vez de abrir un turno que no se podría registrar', async () => {
      api.open.mockRejectedValue(new ApiError('UNAUTHORIZED'));
      await expect(shifts.open(island(1, 'isle-1'))).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
      expect(shifts.current()).toBeUndefined();
    });

    it('volver a elegir la misma isla continúa el turno abierto, también sin conexión (no abre otro)', async () => {
      await shifts.open(island(1, 'isle-1'));
      const clientId = shifts.current()!.clientId;

      network.set(false);
      expect(await shifts.open(island(1, 'isle-1'))).toBe(true);

      expect(api.open).toHaveBeenCalledTimes(1);
      expect(shifts.current()?.clientId).toBe(clientId);
      expect(stored()).toHaveLength(1);
    });

    it('un turno que quedó solo en el equipo (abierto antes de esta regla) se continúa sin conexión y se registra después', async () => {
      const local = localShift(1, 'isle-1');
      network.set(false);

      expect(await shifts.open(island(1, 'isle-1'))).toBe(false);
      expect(api.open).not.toHaveBeenCalled();

      network.set(true);
      expect(await shifts.open(island(1, 'isle-1'))).toBe(true);
      expect(api.open).toHaveBeenCalledWith('org-1', 'isle-1', local.clientId);
      expect(stored()).toHaveLength(1);
    });

    it('una isla de ejemplo (sin id del servidor) se abre solo en el equipo', async () => {
      expect(await shifts.open(island(1))).toBe(true);
      expect(api.open).not.toHaveBeenCalled();
      expect(shifts.current()).toBeDefined();
    });

    it('sin organización no se puede abrir', async () => {
      auth.session.set({ email: 'ana@x.co', name: 'Ana', token: 't' });
      await expect(shifts.open(island(1, 'isle-1'))).rejects.toMatchObject({ code: 'NO_ORGANIZATION' });
    });
  });

  describe('cerrar', () => {
    it('marca el turno como cerrado y ya no hay turno actual', async () => {
      await shifts.open(island(1, 'isle-1'));
      shifts.closeCurrent();

      expect(shifts.current()).toBeUndefined();
      expect(stored()[0].closedAt).toBeDefined();
      expect(shifts.pendingCount()).toBe(1);
    });

    it('el turno de una isla de ejemplo se descarta', async () => {
      await shifts.open(island(1));
      shifts.closeCurrent();
      expect(stored()).toEqual([]);
    });

    it('sin turno abierto no hace nada', () => {
      expect(() => shifts.closeCurrent()).not.toThrow();
    });
  });

  describe('lecturas de las mangueras', () => {
    const withKeys = (id: number, key: string): Island => ({ ...island(id, key) });
    const readings = [
      { hoseId: 121, hoseKey: 'h-121', initial: 1000 },
      { hoseId: 122, initial: 500 }
    ];

    it('el turno guarda las lecturas iniciales y las envía al servidor al abrir (solo las que tienen id del servidor)', async () => {
      await shifts.open(withKeys(1, 'isle-1'), readings);

      expect(shifts.current()?.readings).toEqual(readings);
      expect(api.open).toHaveBeenCalledWith('org-1', 'isle-1', expect.any(String), [{ hose: 'h-121', volume: 1000 }]);
    });

    it('si el turno quedó solo en el equipo, las lecturas viajan cuando se registra', async () => {
      localShift(1, 'isle-1', { readings });

      await shifts.sync();

      expect(api.open).toHaveBeenCalledWith('org-1', 'isle-1', expect.any(String), [{ hose: 'h-121', volume: 1000 }]);
    });

    it('al cerrar guarda la lectura final de cada manguera y la envía con el cierre', async () => {
      await shifts.open(withKeys(1, 'isle-1'), readings);

      shifts.closeCurrent({ 121: 1012.5, 122: 530 });
      await shifts.sync();

      expect(api.close).toHaveBeenCalledWith('org-1', 'srv-1', [{ hose: 'h-121', volume: 1012.5 }]);
    });

    it('sin lecturas la apertura y el cierre son los de siempre', async () => {
      await shifts.open(withKeys(1, 'isle-1'));
      shifts.closeCurrent();
      await shifts.sync();

      expect(api.open).toHaveBeenCalledWith('org-1', 'isle-1', expect.any(String));
      expect(api.close).toHaveBeenCalledWith('org-1', 'srv-1');
    });

    it('openFor devuelve el turno abierto del usuario en la isla', async () => {
      const isle = withKeys(1, 'isle-1');
      expect(shifts.openFor(isle)).toBeUndefined();
      await shifts.open(isle);
      expect(shifts.openFor(isle)?.islandId).toBe(1);
      expect(shifts.openFor(withKeys(2, 'isle-2'))).toBeUndefined();
    });
  });

  describe('ticket de cierre', () => {
    const ticket = { body: { shift: { id_shift: 'srv-1' }, data: { gen: {}, surt: [], Tpago: [] } } };

    it('con impresora (la del datáfono o una Bluetooth) imprime el ticket que entregó el servidor al cerrar', async () => {
      printer.hasPrinter.set(true);
      api.close.mockResolvedValue({ ticket });
      localShift(1, 'isle-1', { serverId: 'srv-1', closedAt: Date.now() });

      expect(await shifts.sync()).toEqual({ ok: true });

      expect(printer.printShiftClosure).toHaveBeenCalledWith(ticket);
    });

    it('sin impresora no imprime nada', async () => {
      api.close.mockResolvedValue({ ticket });
      localShift(1, 'isle-1', { serverId: 'srv-1', closedAt: Date.now() });

      expect(await shifts.sync()).toEqual({ ok: true });

      expect(printer.printShiftClosure).not.toHaveBeenCalled();
    });

    it('si el servidor no entregó el ticket o no se pudo imprimir, el turno queda cerrado y se avisa', async () => {
      printer.hasPrinter.set(true);
      localShift(1, 'isle-1', { serverId: 'srv-1', closedAt: Date.now() });

      const without = await shifts.sync();

      expect(without.notice).toContain('el servidor no entregó el ticket de cierre');
      expect(shifts.pendingCount()).toBe(0);

      api.close.mockResolvedValue({ ticket });
      printer.printShiftClosure.mockResolvedValue({ status: 'failed', message: 'Verifica la impresora del equipo.' });
      localShift(2, 'isle-2', { clientId: 'local-2b', serverId: 'srv-2', closedAt: Date.now() });

      const failed = await shifts.sync();
      expect(failed.notice).toContain('no se pudo imprimir el ticket de cierre');
      expect(failed.notice).toContain('Verifica la impresora del equipo.');
      expect(shifts.pendingCount()).toBe(0);
    });
  });

  describe('sync', () => {
    it('registra los turnos que quedaron solo en el equipo', async () => {
      localShift(1, 'isle-1');

      expect(await shifts.sync()).toEqual({ ok: true });

      expect(shifts.current()?.serverId).toBe('srv-1');
      expect(shifts.pendingCount()).toBe(0);
    });

    it('envía las ventas del turno antes de cerrarlo, y después lo borra del equipo', async () => {
      await shifts.open(island(1, 'isle-1'));
      shifts.closeCurrent();
      const order: string[] = [];
      api.close.mockImplementation(async () => {
        order.push('cierre');
        return {};
      });

      await shifts.sync(async () => void order.push('ventas'));

      expect(order).toEqual(['ventas', 'cierre']);
      expect(api.close).toHaveBeenCalledWith('org-1', 'srv-1');
      expect(stored()).toEqual([]);
    });

    it('un turno que quedó solo en el equipo y ya se cerró se abre y luego se cierra', async () => {
      localShift(1, 'isle-1', { closedAt: Date.now() });

      await shifts.sync();

      expect(api.open).toHaveBeenCalledTimes(1);
      expect(api.close).toHaveBeenCalledWith('org-1', 'srv-1');
      expect(stored()).toEqual([]);
    });

    it('si el cierre falla por la red, el turno sigue pendiente', async () => {
      await shifts.open(island(1, 'isle-1'));
      shifts.closeCurrent();
      api.close.mockRejectedValue(new ApiError('NETWORK'));

      expect(await shifts.sync()).toMatchObject({ ok: false, stopped: { code: 'NETWORK' } });
      expect(shifts.pendingCount()).toBe(1);
    });

    it('si no se pudieron enviar las ventas del turno, no lo cierra', async () => {
      await shifts.open(island(1, 'isle-1'));
      shifts.closeCurrent();

      const result = await shifts.sync(async () => { throw new Error('sin ventas'); });

      expect(result).toEqual({ ok: false });
      expect(api.close).not.toHaveBeenCalled();
      expect(shifts.pendingCount()).toBe(1);
    });

    it('si el servidor rechaza una apertura se detiene y dice el motivo; los siguientes turnos no se envían', async () => {
      localShift(1, 'isle-1', { openedAt: 1, closedAt: 5 });
      localShift(2, 'isle-2', { openedAt: 2 });
      api.open.mockRejectedValueOnce(new ApiError('ISLE_BUSY', 'La isla está ocupada por Luis.'));

      const result = await shifts.sync();

      expect(result.ok).toBe(false);
      expect(result.conflict).toBe('No se pudo registrar el turno de Isla 1: La isla está ocupada por Luis.');
      expect(api.open).toHaveBeenCalledTimes(1);
    });

    it('si el servidor ya no tiene el turno abierto (lo cerró un administrador), lo descarta', async () => {
      await shifts.open(island(1, 'isle-1'));
      shifts.closeCurrent();
      api.close.mockRejectedValue(new ApiError('SHIFT_ALREADY_CLOSED'));
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      expect(await shifts.sync()).toEqual({ ok: true });
      expect(stored()).toEqual([]);
    });

    it('si el servidor rechaza el cierre por otro motivo, el turno no se pierde: queda pendiente con su motivo', async () => {
      await shifts.open(island(1, 'isle-1'));
      shifts.closeCurrent();
      api.close.mockRejectedValue(new ApiError('UNKNOWN', 'Lecturas inválidas.'));

      const result = await shifts.sync();

      expect(result.ok).toBe(false);
      expect(result.conflict).toContain('Lecturas inválidas.');
      expect(stored()).toHaveLength(1);
    });

    it('sin conexión no hace nada', async () => {
      await shifts.open(island(1, 'isle-1'));
      shifts.closeCurrent();
      network.set(false);

      await shifts.sync();

      expect(api.close).not.toHaveBeenCalled();
    });

    it('solo envía los turnos del usuario con sesión iniciada (el token es suyo)', async () => {
      localShift(1, 'isle-1', { closedAt: Date.now() });
      login('otro@x.co');

      await shifts.sync();

      expect(api.open).not.toHaveBeenCalled();
      expect(stored()).toHaveLength(1);
      expect(shifts.pendingCount()).toBe(0);
    });
  });
});

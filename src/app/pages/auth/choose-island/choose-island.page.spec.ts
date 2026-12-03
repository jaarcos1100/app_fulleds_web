import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MOCK_ISLANDS } from '../../../core/data/mock-catalog';
import { Island } from '../../../core/models';
import { ApiError } from '../../../core/api/api-error';
import { AuthService } from '../../../core/services/auth.service';
import { HoseReadingsService } from '../../../core/services/hose-readings.service';
import { NetworkService } from '../../../core/services/network.service';
import { RestrictionService } from '../../../core/services/restriction.service';
import { OPEN_NEEDS_CONNECTION, ShiftService } from '../../../core/services/shift.service';
import { StationService } from '../../../core/services/station.service';
import { SyncService } from '../../../core/services/sync.service';
import { setup, textOf } from '../../../../testing/component-test';
import { ChooseIslandPage } from './choose-island.page';

describe('ChooseIslandPage', () => {
  /** El servicio de islas, con señales que cada prueba puede cambiar. */
  const station = {
    islands: signal<Island[]>([]),
    loading: signal(false),
    error: signal(''),
    notice: signal(''),
    load: vi.fn()
  };

  /** El servicio de turnos: `open` lo controla cada prueba; `current` es el turno abierto en este equipo. */
  const shift = {
    open: vi.fn(),
    needsConnection: vi.fn(),
    current: signal<{ islandId: number } | undefined>(undefined)
  };

  /** Las lecturas de las mangueras: por defecto no hay nada que pedir (`[]`); `undefined` es que el islero canceló. */
  const readings = { askInitial: vi.fn() };

  /** Las restricciones de venta: al abrir el turno se descargan. */
  const restrictions = { sync: vi.fn() };

  /** La sincronización: al elegir una isla se envía lo pendiente antes de abrir el turno. */
  const sync = { syncAndWait: vi.fn() };

  let fixture: ComponentFixture<ChooseIslandPage>;
  let page: ChooseIslandPage;
  let stubs: ReturnType<typeof setup>['stubs'];
  const el = (): HTMLElement => fixture.nativeElement;

  beforeEach(() => {
    localStorage.clear();
    station.islands.set(MOCK_ISLANDS);
    station.loading.set(false);
    station.error.set('');
    station.notice.set('');
    station.load.mockReset();
    shift.open.mockReset();
    shift.current.set(undefined);
    shift.needsConnection.mockReset().mockReturnValue(false);
    readings.askInitial.mockReset().mockResolvedValue([]);
    restrictions.sync.mockReset().mockResolvedValue(undefined);
    sync.syncAndWait.mockReset().mockResolvedValue(undefined);
    ({ fixture, stubs } = setup(ChooseIslandPage, [
      { provide: SyncService, useValue: sync },
      { provide: StationService, useValue: station },
      { provide: ShiftService, useValue: shift },
      { provide: HoseReadingsService, useValue: readings },
      { provide: RestrictionService, useValue: restrictions }
    ]));
    TestBed.inject(NetworkService).set(true);
    TestBed.inject(AuthService).session.set({ email: 'ana@x.co', name: 'Ana', token: 't', organizationId: 'org-1' });
    page = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('lista las islas', () => {
    const buttons = Array.from<HTMLElement>(el().querySelectorAll('.island'));
    expect(buttons.map(b => textOf(b))).toEqual(MOCK_ISLANDS.map(i => `${i.name} ${i.info}`));
    expect(el().querySelector('.error')).toBeNull();
    expect(el().querySelector('.notice')).toBeNull();
    expect(el().querySelector('.loading')).toBeNull();
  });

  it('al entrar a la pantalla carga las islas', () => {
    page.ionViewWillEnter();
    expect(station.load).toHaveBeenCalledTimes(1);
  });

  it('al elegir una isla abre el turno, la guarda y va al menú', async () => {
    shift.open.mockResolvedValue(true);

    await page.select(MOCK_ISLANDS[1]);

    expect(shift.open).toHaveBeenCalledWith(MOCK_ISLANDS[1]);
    expect(TestBed.inject(AuthService).island()?.id).toBe(MOCK_ISLANDS[1].id);
    expect(stubs.nav.navigateRoot).toHaveBeenCalledWith('/operator');
    expect(restrictions.sync).toHaveBeenCalledWith('org-1', true);
    expect(stubs.toast.presentToastWarning).not.toHaveBeenCalled();
  });

  it('pide las lecturas de las mangueras y abre el turno con ellas', async () => {
    const taken = [{ hoseId: 121, hoseKey: 'h-121', initial: 1500.5 }];
    readings.askInitial.mockResolvedValue(taken);
    shift.open.mockResolvedValue(true);

    await page.select(MOCK_ISLANDS[0]);

    expect(readings.askInitial).toHaveBeenCalledWith(MOCK_ISLANDS[0]);
    expect(shift.open).toHaveBeenCalledWith(MOCK_ISLANDS[0], taken);
    expect(stubs.nav.navigateRoot).toHaveBeenCalledWith('/operator');
  });

  it('después de las lecturas, mientras se registra el turno, muestra que lo está abriendo en lugar de la lista', async () => {
    let finishOpen: (registered: boolean) => void = () => undefined;
    shift.open.mockReturnValue(new Promise<boolean>(resolve => (finishOpen = resolve)));

    const selecting = page.select(MOCK_ISLANDS[0]);
    await vi.waitFor(() => expect(shift.open).toHaveBeenCalled());
    fixture.detectChanges();

    expect(el().querySelector('.opening ion-spinner')).not.toBeNull();
    expect(textOf(el().querySelector('.opening'))).toBe(`Abriendo el turno de ${MOCK_ISLANDS[0].name}…`);
    expect(el().querySelector('.islands')).toBeNull();

    finishOpen(true);
    await selecting;
    fixture.detectChanges();

    expect(el().querySelector('.opening')).toBeNull();
  });

  it('si el islero cancela las lecturas no se abre el turno ni se entra', async () => {
    readings.askInitial.mockResolvedValue(undefined);

    await page.select(MOCK_ISLANDS[0]);

    expect(shift.open).not.toHaveBeenCalled();
    expect(TestBed.inject(AuthService).island()).toBeNull();
    expect(stubs.nav.navigateRoot).not.toHaveBeenCalled();
    expect(page.openingMessage()).toBe('');
  });

  it('sin conexión no se puede abrir un turno nuevo: lo dice antes de pedir las lecturas y no entra', async () => {
    shift.needsConnection.mockReturnValue(true);

    await page.select(MOCK_ISLANDS[0]);
    fixture.detectChanges();

    expect(textOf(el().querySelector('.error'))).toBe(OPEN_NEEDS_CONNECTION);
    expect(readings.askInitial).not.toHaveBeenCalled();
    expect(shift.open).not.toHaveBeenCalled();
    expect(stubs.nav.navigateRoot).not.toHaveBeenCalled();
    expect(page.opening()).toBe(false);
  });

  it('si el servidor no responde al abrir, muestra el mensaje y no entra', async () => {
    shift.open.mockRejectedValue(new ApiError('NETWORK', OPEN_NEEDS_CONNECTION));

    await page.select(MOCK_ISLANDS[0]);
    fixture.detectChanges();

    expect(textOf(el().querySelector('.error'))).toBe(OPEN_NEEDS_CONNECTION);
    expect(stubs.nav.navigateRoot).not.toHaveBeenCalled();
  });

  it('con conexión no muestra el aviso de sin conexión; sin ella avisa que abrir un turno nuevo necesita internet', () => {
    expect(el().querySelector('.offline-hint')).toBeNull();

    TestBed.inject(NetworkService).set(false);
    fixture.detectChanges();

    expect(textOf(el().querySelector('.offline-hint'))).toContain('abrir uno nuevo necesita internet');
  });

  it('si el turno ya estaba registrado pero la apertura lo deja solo en el equipo, lo avisa y entra igual', async () => {
    shift.open.mockResolvedValue(false);

    await page.select(MOCK_ISLANDS[0]);

    expect(stubs.toast.presentToastWarning).toHaveBeenCalledWith(expect.stringContaining('sin conexión'));
    expect(stubs.nav.navigateRoot).toHaveBeenCalledWith('/operator');
  });

  it('si el servidor rechaza el turno (isla ocupada) muestra el motivo, no entra y actualiza las islas', async () => {
    shift.open.mockRejectedValue(new ApiError('ISLE_BUSY', 'La isla está ocupada por Ana Ruiz desde las 8:30 a. m.'));

    await page.select(MOCK_ISLANDS[0]);
    fixture.detectChanges();

    expect(textOf(el().querySelector('.error'))).toBe('La isla está ocupada por Ana Ruiz desde las 8:30 a. m.');
    expect(TestBed.inject(AuthService).island()).toBeNull();
    expect(stubs.nav.navigateRoot).not.toHaveBeenCalled();
    expect(station.load).toHaveBeenCalledTimes(1);
  });

  describe('con una isla ocupada por otra persona', () => {
    beforeEach(() => {
      station.islands.set([{ ...MOCK_ISLANDS[0], occupied: { user: 'Ana Ruiz', since: '2026-10-26T08:30:00.000Z' } }, MOCK_ISLANDS[1]]);
      fixture.detectChanges();
    });

    it('la muestra deshabilitada, con quién la ocupa y desde cuándo', () => {
      const [busy, free] = Array.from<HTMLButtonElement>(el().querySelectorAll('.island'));
      expect(busy.disabled).toBe(true);
      expect(textOf(busy)).toContain('Ocupada por Ana Ruiz desde el 26/10 a las 8:30');
      expect(free.disabled).toBe(false);
    });

    it('no abre el turno al tocarla', async () => {
      await page.select(station.islands()[0]);
      expect(shift.open).not.toHaveBeenCalled();
    });

    it('si el turno abierto en este equipo es de esa isla, se puede retomar', async () => {
      shift.current.set({ islandId: station.islands()[0].id });
      shift.open.mockResolvedValue(true);

      await page.select(station.islands()[0]);

      expect(shift.open).toHaveBeenCalled();
    });
  });

  describe('mientras carga', () => {
    beforeEach(() => {
      station.loading.set(true);
      fixture.detectChanges();
    });

    it('muestra un spinner en lugar de la lista', () => {
      expect(el().querySelector('.loading ion-spinner')).not.toBeNull();
      expect(el().querySelector('.loading')?.getAttribute('aria-label')).toBe('Cargando islas');
      expect(el().querySelector('.islands')).toBeNull();
    });
  });

  describe('con un error y sin islas que mostrar', () => {
    beforeEach(() => {
      station.islands.set([]);
      station.error.set('Sin conexión, y no hay islas guardadas en este equipo.');
      fixture.detectChanges();
    });

    it('muestra el mensaje y un botón para reintentar, y no la lista', () => {
      expect(textOf(el().querySelector('.error'))).toBe('Sin conexión, y no hay islas guardadas en este equipo.');
      expect(textOf(el().querySelector('ion-button'))).toBe('Reintentar');
      expect(el().querySelector('.islands')).toBeNull();
    });

    it('Reintentar vuelve a cargar las islas', () => {
      (el().querySelector('ion-button') as HTMLElement).click();
      expect(station.load).toHaveBeenCalledTimes(1);
    });
  });

  describe('mostrando las islas guardadas', () => {
    beforeEach(() => {
      station.notice.set('Sin conexión. Mostrando las islas guardadas (actualizadas el 26/10/2026, 8:30 a. m.).');
      fixture.detectChanges();
    });

    it('muestra el aviso junto con la lista, y un botón para actualizar', () => {
      expect(textOf(el().querySelector('.notice'))).toContain('Mostrando las islas guardadas');
      expect(el().querySelectorAll('.island')).toHaveLength(MOCK_ISLANDS.length);
      expect(textOf(el().querySelector('ion-button'))).toBe('Actualizar');
    });

    it('Actualizar vuelve a cargar las islas', () => {
      (el().querySelector('ion-button') as HTMLElement).click();
      expect(station.load).toHaveBeenCalledTimes(1);
    });
  });

  it('con las islas al día no hay botón de actualizar', () => {
    expect(el().querySelector('ion-button')).toBeNull();
  });

  it('el menú flotante solo ofrece ayuda y cerrar sesión', () => {
    const toolbar = el().querySelector('app-toolbar-custom') as unknown as { showNav: boolean } | null;
    expect(toolbar).not.toBeNull();
    expect(toolbar?.showNav).toBe(false);
  });
});

import { ComponentFixture } from '@angular/core/testing';
import { fakeModal, setup, Stubs, textOf } from '../../../testing/component-test';
import { HoseReadingRow, HoseReadingsDialogComponent } from './hose-readings-dialog.component';
import { HoseVolumeDialogComponent } from './hose-volume-dialog.component';

const row = (changes: Partial<HoseReadingRow>): HoseReadingRow => ({
  hoseId: 121, hoseKey: 'h-121', label: 'Surtidor 100 · Lado 1 · DIESEL · Manguera 121',
  pumpId: 100, pumpName: 'Surtidor 100', side: 0, product: 'DIESEL', fuel: 'diesel', ...changes
});

describe('HoseReadingsDialogComponent', () => {
  let fixture: ComponentFixture<HoseReadingsDialogComponent>;
  let dialog: HoseReadingsDialogComponent;
  let stubs: Stubs;

  const open = (rows: HoseReadingRow[], mode: 'open' | 'close' = 'open') => {
    ({ fixture, stubs } = setup(HoseReadingsDialogComponent));
    dialog = fixture.componentInstance;
    dialog.mode = mode;
    dialog.rows = rows;
    fixture.detectChanges();
  };
  const cards = () => Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.hose'));
  /** Registra un volumen como lo haría el cuadro pequeño. */
  const register = async (target: HoseReadingRow, volume: number) => {
    stubs.modal.create.mockResolvedValue(fakeModal('confirm', volume));
    await dialog.edit(target);
    fixture.detectChanges();
  };

  beforeEach(() => localStorage.clear());

  describe('al abrir el turno', () => {
    const rows = [
      row({ previous: 1500 }),
      row({ hoseId: 124, hoseKey: 'h-124', side: 1, label: 'Surtidor 100 · Lado 2 · DIESEL · Manguera 124' })
    ];
    beforeEach(() => open(rows));

    it('muestra una tarjeta por manguera, en su surtidor y lado, todas en 0 GAL (el islero lee el contador)', () => {
      const text = textOf(fixture.nativeElement);
      expect(text).toContain('Surtidor 100');
      expect(text).toContain('Lado 1');
      expect(text).toContain('Lado 2');
      expect(cards()).toHaveLength(2);
      expect(textOf(cards()[0])).toContain('121 DIESEL');
      expect(textOf(cards()[0])).toContain('0 GAL');
      expect(textOf(cards()[1])).toContain('124 DIESEL');
      expect(textOf(cards()[1])).toContain('0 GAL');
      // ni siquiera lo que dejó el turno anterior se escribe de antemano
      expect(textOf(fixture.nativeElement)).not.toContain('1500');
    });

    it('tocar una manguera abre el cuadro para registrar su volumen y lo guarda', async () => {
      await register(rows[1], 820.5);

      expect(stubs.modal.create).toHaveBeenCalledWith(expect.objectContaining({
        component: HoseVolumeDialogComponent,
        componentProps: { label: rows[1].label, value: 0 }
      }));
      expect(textOf(cards()[1])).toContain('820.5 GAL');
    });

    it('si se cancela el cuadro, el volumen no cambia', async () => {
      stubs.modal.create.mockResolvedValue(fakeModal('cancel'));

      await dialog.edit(rows[1]);
      fixture.detectChanges();

      expect(textOf(cards()[1])).toContain('0 GAL');
    });

    it('no compara con lo que quedó al cerrar el turno anterior: no avisa nada, como FullEDS Lite', async () => {
      await register(rows[0], 1600);

      expect(textOf(cards()[0])).toContain('1600 GAL');
      expect(textOf(cards()[0])).not.toContain('Distinta');
    });

    it('no deja continuar mientras falte el volumen de alguna manguera', async () => {
      await register(rows[0], 1500);

      dialog.confirm();
      fixture.detectChanges();

      expect(textOf(fixture.nativeElement)).toContain('Debes diligenciar el volumen de todas las mangueras.');
      expect(stubs.modal.dismiss).not.toHaveBeenCalled();
    });

    it('con todas las mangueras registradas entrega las lecturas confirmadas', async () => {
      await register(rows[0], 1500);
      await register(rows[1], 820.5);

      dialog.confirm();

      expect(stubs.modal.dismiss).toHaveBeenCalledWith([
        { hoseId: 121, hoseKey: 'h-121', value: 1500 },
        { hoseId: 124, hoseKey: 'h-124', value: 820.5 }
      ], 'confirm');
    });
  });

  describe('al cerrar el turno', () => {
    const rows = [row({ previous: 1000 })];
    beforeEach(() => open(rows, 'close'));

    it('parte en 0 GAL y no muestra la lectura esperada: el islero debe leer el contador', () => {
      expect(textOf(cards()[0])).toContain('0 GAL');
      expect(textOf(fixture.nativeElement)).not.toContain('1012.5');
      expect(textOf(fixture.nativeElement)).not.toContain('Esperada');
    });

    it('no deja cerrar sin registrar la lectura', () => {
      dialog.confirm();
      fixture.detectChanges();

      expect(textOf(fixture.nativeElement)).toContain('Debes diligenciar el volumen de todas las mangueras.');
      expect(stubs.modal.dismiss).not.toHaveBeenCalled();
    });

    it('no compara con lo vendido en la app: se confirma lo que lea el islero, como en FullEDS Lite', async () => {
      await register(rows[0], 1020);

      expect(textOf(cards()[0])).toContain('1020 GAL');
      expect(textOf(cards()[0])).not.toContain('Marca');

      dialog.confirm();
      expect(stubs.modal.dismiss).toHaveBeenCalledWith([{ hoseId: 121, hoseKey: 'h-121', value: 1020 }], 'confirm');
    });

    it('la lectura final no puede ser menor que la inicial', async () => {
      await register(rows[0], 900);

      dialog.confirm();
      fixture.detectChanges();

      expect(textOf(fixture.nativeElement)).toContain('la lectura final no puede ser menor que la inicial (1000)');
      expect(stubs.modal.dismiss).not.toHaveBeenCalled();
    });

    it('una diferencia de más de 20000 galones se toma por error de digitación', async () => {
      await register(rows[0], 25000);

      dialog.confirm();
      fixture.detectChanges();

      expect(textOf(fixture.nativeElement)).toContain('supera 20000 galones');
      expect(stubs.modal.dismiss).not.toHaveBeenCalled();
    });
  });
});

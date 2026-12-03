import { setup, textOf } from '../../../testing/component-test';
import { HoseVolumeDialogComponent } from './hose-volume-dialog.component';

describe('HoseVolumeDialogComponent', () => {
  beforeEach(() => localStorage.clear());

  const open = (value = 0) => {
    const ctx = setup(HoseVolumeDialogComponent);
    ctx.fixture.componentInstance.label = 'Surtidor 100 · Lado 1 · DIESEL · Manguera 121';
    ctx.fixture.componentInstance.value = value;
    ctx.fixture.detectChanges();
    const input: HTMLInputElement = ctx.fixture.nativeElement.querySelector('input');
    const type = (text: string) => {
      input.value = text;
      input.dispatchEvent(new Event('input'));
      ctx.fixture.detectChanges();
    };
    return { ...ctx, input, type };
  };

  it('muestra de qué manguera es y parte del valor registrado', () => {
    const { fixture, input } = open(1500.5);

    expect(textOf(fixture.nativeElement)).toContain('Registrar volumen de manguera');
    expect(textOf(fixture.nativeElement)).toContain('Manguera 121');
    expect(input.value).toBe('1500.5');
  });

  it('al continuar entrega el número digitado (acepta coma decimal)', () => {
    const { fixture, stubs, type } = open();
    type('820,5');

    fixture.componentInstance.confirm();

    expect(stubs.modal.dismiss).toHaveBeenCalledWith(820.5, 'confirm');
  });

  it('un campo vacío o con letras no se acepta y dice por qué', () => {
    const { fixture, stubs, type } = open();

    type('');
    fixture.componentInstance.confirm();
    fixture.detectChanges();
    expect(textOf(fixture.nativeElement)).toContain('Este campo es obligatorio');

    type('abc');
    fixture.componentInstance.confirm();
    fixture.detectChanges();
    expect(textOf(fixture.nativeElement)).toContain('Ingresa un valor numérico válido');
    expect(stubs.modal.dismiss).not.toHaveBeenCalled();
  });
});

import { setup } from '../../../../testing/component-test';
import { PlateDialogComponent } from './plate-dialog.component';

describe('PlateDialogComponent', () => {
  const create = (value = '') => {
    const ctx = setup(PlateDialogComponent);
    ctx.fixture.componentInstance.value = value;
    ctx.fixture.detectChanges();
    return { ...ctx, dialog: ctx.fixture.componentInstance };
  };

  it('precarga la placa recibida en mayúsculas', () => {
    const { dialog } = create('abc123');
    expect(dialog.plate.value).toBe('ABC123');
  });

  it('pasa a mayúsculas lo que se escribe', () => {
    const { dialog } = create();
    dialog.plate.setValue('xyz987');
    dialog.onInput();
    expect(dialog.plate.value).toBe('XYZ987');
  });

  it('exige la placa', () => {
    const { dialog, stubs } = create();
    dialog.accept();
    expect(dialog.error()).toBe('Este campo es obligatorio');
    expect(stubs.modal.dismiss).not.toHaveBeenCalled();
  });

  it('exige 6 caracteres', () => {
    const { dialog, stubs } = create();
    dialog.plate.setValue('ABC12');
    dialog.accept();
    expect(dialog.error()).toBe('La placa debe tener 6 dígitos');
    expect(stubs.modal.dismiss).not.toHaveBeenCalled();
  });

  it('con una placa válida cierra devolviéndola', () => {
    const { dialog, stubs } = create();
    dialog.plate.setValue(' abc123 ');
    dialog.accept();
    expect(stubs.modal.dismiss).toHaveBeenCalledWith('ABC123', 'saved');
  });
});

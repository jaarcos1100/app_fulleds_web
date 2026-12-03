import { SAMPLE_BASKET } from '../../../../testing/basket-fixtures';
import { setup, textOf } from '../../../../testing/component-test';
import { QuantityDialogComponent } from './quantity-dialog.component';

describe('QuantityDialogComponent', () => {
  const create = () => {
    const ctx = setup(QuantityDialogComponent);
    ctx.fixture.componentInstance.product = SAMPLE_BASKET[0]; // Agua 600ml, $2.500 + 19%
    ctx.fixture.detectChanges();
    return { ...ctx, dialog: ctx.fixture.componentInstance };
  };

  it('muestra el producto y su precio con impuesto', () => {
    const { fixture } = create();
    expect(textOf(fixture.nativeElement.querySelector('h1'))).toBe('Agua 600ml');
    expect(textOf(fixture.nativeElement.querySelector('.dialog-text'))).toBe('$2.975');
  });

  it('empieza en 1 unidad', () => {
    expect(create().dialog.quantity.value).toBe(1);
  });

  it('devuelve la cantidad elegida', () => {
    const { dialog, stubs } = create();
    dialog.quantity.setValue(4);
    dialog.accept();
    expect(stubs.modal.dismiss).toHaveBeenCalledWith(4, 'saved');
  });

  it.each([0, -2, 1000, null])('rechaza la cantidad %s', value => {
    const { dialog, stubs } = create();
    dialog.quantity.setValue(value);
    dialog.accept();
    expect(dialog.error()).toBe('Cantidad inválida (1 a 999)');
    expect(stubs.modal.dismiss).not.toHaveBeenCalled();
  });
});

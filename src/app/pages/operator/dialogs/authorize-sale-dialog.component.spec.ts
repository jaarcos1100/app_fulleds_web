import { TestBed } from '@angular/core/testing';
import { Hose } from '../../../core/models';
import { ClientService } from '../../../core/services/client.service';
import { SalesService } from '../../../core/services/sales.service';
import { setup, textOf } from '../../../../testing/component-test';
import { AuthorizeSaleDialogComponent, QUICK_AMOUNTS } from './authorize-sale-dialog.component';

const hose: Hose = { id: 121, product: 'DIESEL', fuel: 'diesel', price: 11800 }; // $11.800 el galón

describe('AuthorizeSaleDialogComponent', () => {
  const create = () => {
    const ctx = setup(AuthorizeSaleDialogComponent);
    ctx.fixture.componentInstance.hose = hose;
    ctx.fixture.detectChanges();
    return { ...ctx, dialog: ctx.fixture.componentInstance, sales: TestBed.inject(SalesService) };
  };

  /** Lo que hace el islero al escribir en el campo de dinero o de volumen. */
  const typeMoney = (dialog: AuthorizeSaleDialogComponent, value: number | null) => {
    dialog.money.setValue(value);
    dialog.onMoneyInput();
  };
  const typeVolume = (dialog: AuthorizeSaleDialogComponent, value: number | null) => {
    dialog.volume.setValue(value);
    dialog.onVolumeInput();
  };

  beforeEach(() => localStorage.clear());

  it('al autorizar adelanta la consulta de los clientes de la placa, para que ya estén al elegir el cliente', async () => {
    const clients = { search: vi.fn().mockResolvedValue([]), clientsForPlate: vi.fn().mockResolvedValue([]) };
    const ctx = setup(AuthorizeSaleDialogComponent, [{ provide: ClientService, useValue: clients }]);
    ctx.fixture.componentInstance.hose = hose;
    ctx.fixture.detectChanges();
    const dialog = ctx.fixture.componentInstance;
    dialog.plate.setValue('abc123');
    typeMoney(dialog, 20000);

    await dialog.authorize();

    expect(clients.clientsForPlate).toHaveBeenCalledWith('ABC123');
  });

  it('como FullEDS Lite: volumen y dinero, sin modo Full', () => {
    const { fixture } = create();
    const placeholders = Array.from<HTMLInputElement>(fixture.nativeElement.querySelectorAll('input[type=number]'))
      .map(input => input.getAttribute('placeholder'));

    expect(placeholders).toEqual(['Cantidad de volumen (galones)', 'Cantidad de dinero']);
    expect(fixture.nativeElement.querySelector('.tg')).toBeNull();
    expect(textOf(fixture.nativeElement)).not.toContain('Full');
  });

  it('ofrece los montos rápidos', () => {
    const { fixture } = create();
    const buttons = Array.from(fixture.nativeElement.querySelectorAll('.quick ion-button')).map(b => textOf(b as Element));

    expect(buttons).toHaveLength(QUICK_AMOUNTS.length);
    expect(buttons[0]).toContain('10.000');
    expect(buttons[5]).toContain('200.000');
  });

  it('al escribir dinero calcula el volumen con el precio (3 decimales)', () => {
    const { dialog } = create();

    typeMoney(dialog, 50000);

    expect(dialog.volume.value).toBe(4.237);
    expect(dialog.mode()).toBe('1');
  });

  it('al escribir volumen calcula el dinero con el precio', () => {
    const { dialog } = create();

    typeVolume(dialog, 10);

    expect(dialog.money.value).toBe(118000);
    expect(dialog.mode()).toBe('2');
  });

  it('al borrar lo escrito se borra también el otro valor', () => {
    const { dialog } = create();
    typeMoney(dialog, 50000);

    typeMoney(dialog, null);

    expect(dialog.volume.value).toBeNull();
  });

  it('un monto rápido llena el dinero y el volumen', () => {
    const { dialog } = create();

    dialog.setQuickAmount(60000);

    expect(dialog.money.value).toBe(60000);
    expect(dialog.volume.value).toBe(5.085);
    expect(dialog.mode()).toBe('1');
  });

  it('pasa la placa a mayúsculas', () => {
    const { dialog } = create();
    dialog.plate.setValue('abc123');
    dialog.onPlateInput();
    expect(dialog.plate.value).toBe('ABC123');
  });

  it('exige placa y cantidad', async () => {
    const { dialog, stubs } = create();

    await dialog.authorize();

    expect(dialog.plateError()).toBe('Este campo es obligatorio');
    expect(dialog.valueError()).toBe('Debes ingresar la cantidad de dinero o de volumen');
    expect(stubs.modal.dismiss).not.toHaveBeenCalled();
  });

  it('exige 6 caracteres en la placa', async () => {
    const { dialog } = create();
    dialog.plate.setValue('AB12');
    typeMoney(dialog, 20000);

    await dialog.authorize();

    expect(dialog.plateError()).toBe('La placa debe tener 6 dígitos');
  });

  it.each([0, 10000000])('rechaza un valor de dinero inválido (%s)', async value => {
    const { dialog, stubs } = create();
    dialog.plate.setValue('ABC123');
    typeMoney(dialog, value);

    await dialog.authorize();

    expect(dialog.valueError()).toBe('Debe ser superior a 0 e inferior a $10.000.000 pesos');
    expect(stubs.modal.dismiss).not.toHaveBeenCalled();
  });

  it.each([0, 1000])('rechaza un volumen inválido (%s)', async value => {
    const { dialog, stubs } = create();
    dialog.plate.setValue('ABC123');
    typeVolume(dialog, value);

    await dialog.authorize();

    expect(dialog.valueError()).toBe('Debe ser superior a 0 e inferior a 1000 galones');
    expect(stubs.modal.dismiss).not.toHaveBeenCalled();
  });

  it('autoriza por dinero: crea la venta con ese valor exacto y cierra devolviendo su id', async () => {
    const { dialog, sales, stubs } = create();
    dialog.plate.setValue('ABC123');
    typeMoney(dialog, 50000);

    await dialog.authorize();

    const sale = sales.current();
    expect(sale).toMatchObject({ hose: 121, plaque: 'ABC123', total: 50000, mode: '1', status: 'open' });
    expect(stubs.modal.dismiss).toHaveBeenCalledWith(sale?.id, 'authorized');
  });

  it('autoriza por volumen con ese volumen exacto', async () => {
    const { dialog, sales } = create();
    dialog.plate.setValue('ABC123');
    typeVolume(dialog, 10);

    await dialog.authorize();

    expect(sales.current()).toMatchObject({ volume: 10, total: 118000, mode: '2' });
  });

  it('manda lo último que escribió el islero: si cambia de dinero a volumen, se autoriza por volumen', async () => {
    const { dialog, sales } = create();
    dialog.plate.setValue('ABC123');
    typeMoney(dialog, 50000);
    typeVolume(dialog, 4);

    await dialog.authorize();

    expect(sales.current()).toMatchObject({ volume: 4, mode: '2' });
  });

  it('un dinero que equivale a más de 999 galones se rechaza', async () => {
    const { dialog, stubs } = create();
    dialog.plate.setValue('ABC123');
    const cheap = { ...hose, price: 5 };
    dialog.hose = cheap;
    typeMoney(dialog, 9999999);

    await dialog.authorize();

    expect(dialog.valueError()).toBe('Ese dinero equivale a más de 999 galones');
    expect(stubs.modal.dismiss).not.toHaveBeenCalled();
  });
});

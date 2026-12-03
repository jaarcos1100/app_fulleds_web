import { TestBed } from '@angular/core/testing';
import { Hose } from '../../../core/models';
import { SalesService } from '../../../core/services/sales.service';
import { fakeModal, setup, textOf } from '../../../../testing/component-test';
import { InfoSalePage } from './info-sale.page';

const hose: Hose = { id: 121, product: 'DIESEL', fuel: 'diesel', price: 11800 };

describe('InfoSalePage', () => {
  beforeEach(() => localStorage.clear());

  it('sin venta en curso vuelve a Tanqueos', () => {
    const { fixture, stubs } = setup(InfoSalePage);
    fixture.detectChanges();

    fixture.componentInstance.ionViewWillEnter();

    expect(stubs.nav.navigateRoot).toHaveBeenCalledWith('/operator/tankers');
  });

  it('muestra el resumen de la venta', () => {
    const { fixture } = setup(InfoSalePage);
    TestBed.inject(SalesService).authorizeFuel(hose, 'ABC123', '2', 10); // 10 gal x $11.800
    fixture.detectChanges();

    const text = textOf(fixture.nativeElement);
    expect(text).toContain('RESUMEN DE LA VENTA');
    expect(text).toContain('CONSUMIDOR FINAL - 222222222222');
    expect(text).toContain('Producto: DIESEL');
    expect(text).toContain('Placa: ABC123');
    expect(text).toContain('Valor Unitario: $ 11.800');
    expect(text).toContain('Cantidad: 10');
    expect(text).toContain('Valor Total: $ 118.000');
  });

  it('Continuar lleva a la factura', () => {
    const { fixture, stubs } = setup(InfoSalePage);
    const page = fixture.componentInstance;

    page.next();

    expect(stubs.nav.navigateForward).toHaveBeenCalledWith('/operator/invoice');
  });

  it('permite corregir la placa', async () => {
    const { fixture, stubs } = setup(InfoSalePage);
    const sales = TestBed.inject(SalesService);
    const sale = sales.authorizeFuel(hose, 'ABC123', '1', 20000);
    stubs.modal.create.mockResolvedValue(fakeModal('saved', 'ZZZ999'));

    await fixture.componentInstance.changePlaque();

    expect(sales.byId(sale.id)?.plaque).toBe('ZZZ999');
  });

  it('si se cancela el cambio de placa no se modifica', async () => {
    const { fixture, stubs } = setup(InfoSalePage);
    const sales = TestBed.inject(SalesService);
    const sale = sales.authorizeFuel(hose, 'ABC123', '1', 20000);
    stubs.modal.create.mockResolvedValue(fakeModal('cancel'));

    await fixture.componentInstance.changePlaque();

    expect(sales.byId(sale.id)?.plaque).toBe('ABC123');
  });
});

import { TestBed } from '@angular/core/testing';
import { MOCK_ISLANDS } from '../../../core/data/mock-catalog';
import { AuthService } from '../../../core/services/auth.service';
import { SalesService } from '../../../core/services/sales.service';
import { fakeModal, setup, textOf } from '../../../../testing/component-test';
import { TankersPage } from './tankers.page';

describe('TankersPage', () => {
  const create = () => {
    const ctx = setup(TankersPage);
    TestBed.inject(AuthService).selectIsland(MOCK_ISLANDS[0]); // Isla 1: surtidor 100, mangueras 121-124
    ctx.fixture.detectChanges();
    return ctx;
  };
  const hoses = (el: HTMLElement) => Array.from<HTMLElement>(el.querySelectorAll('.hose'));

  beforeEach(() => localStorage.clear());

  it('muestra los combustibles, el surtidor y sus mangueras por lado', () => {
    const { fixture } = create();
    const el: HTMLElement = fixture.nativeElement;

    expect(Array.from(el.querySelectorAll('.infographic')).map(i => textOf(i))).toEqual(['Gasolina', 'Diesel', 'Urea']);
    expect(textOf(el.querySelector('.pump h3'))).toBe('Surtidor 100');
    expect(Array.from(el.querySelectorAll('.side h4')).map(h => textOf(h))).toEqual(['Lado 1', 'Lado 2']);
    expect(hoses(el).map(h => textOf(h))).toEqual([
      'DIESELManguera 121Disponible', 'GASOLINAManguera 122Disponible',
      'DIESELManguera 124Disponible', 'GASOLINAManguera 123Disponible'
    ]);
  });

  it('el título usa el nombre del surtidor y, si no tiene, "Surtidor {id}"', () => {
    const { fixture } = create();
    const el: HTMLElement = fixture.nativeElement;
    const island = MOCK_ISLANDS[0];

    TestBed.inject(AuthService).selectIsland({ ...island, pumps: [{ ...island.pumps[0], name: 'Surtidor Norte' }] });
    fixture.detectChanges();

    expect(textOf(el.querySelector('.pump h3'))).toBe('Surtidor Norte');
  });

  it('cada tarjeta tiene tres filas: número, producto y estado', () => {
    const { fixture } = create();
    const card = hoses(fixture.nativeElement)[0];

    expect(textOf(card.querySelector('.nm'))).toBe('DIESEL');
    expect(textOf(card.querySelector('.id'))).toBe('Manguera 121');
    expect(textOf(card.querySelector('small'))).toBe('Disponible');
  });

  it('al tocar una manguera libre abre el diálogo de carga', async () => {
    const { fixture, stubs } = create();
    stubs.modal.create.mockResolvedValue(fakeModal('cancel'));

    await fixture.componentInstance.openHose(MOCK_ISLANDS[0].pumps[0].sides[0][0]);

    expect(stubs.modal.create).toHaveBeenCalledOnce();
    expect(stubs.modal.create.mock.calls[0][0].componentProps.hose.id).toBe(121);
    expect(stubs.nav.navigateForward).not.toHaveBeenCalled();
  });

  it('si se autoriza la venta pasa al resumen', async () => {
    const { fixture, stubs } = create();
    stubs.modal.create.mockResolvedValue(fakeModal('authorized', 'id-venta'));

    await fixture.componentInstance.openHose(MOCK_ISLANDS[0].pumps[0].sides[0][0]);

    expect(stubs.nav.navigateForward).toHaveBeenCalledWith('/operator/info-sale');
  });

  it('una manguera con venta por facturar va directo al resumen y se marca', async () => {
    const { fixture, stubs } = create();
    const hose = MOCK_ISLANDS[0].pumps[0].sides[0][0];
    const sale = TestBed.inject(SalesService).authorizeFuel(hose, 'ABC123', '1', 20000);
    TestBed.inject(SalesService).currentSaleId.set(null);
    fixture.detectChanges();

    expect(textOf(hoses(fixture.nativeElement)[0])).toContain('Venta por imprimir');

    await fixture.componentInstance.openHose(hose);

    expect(stubs.modal.create).not.toHaveBeenCalled();
    expect(stubs.nav.navigateForward).toHaveBeenCalledWith('/operator/info-sale');
    expect(TestBed.inject(SalesService).currentSaleId()).toBe(sale.id);
  });
});

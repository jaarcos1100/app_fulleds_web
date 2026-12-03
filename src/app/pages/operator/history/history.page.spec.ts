import { TestBed } from '@angular/core/testing';
import { Hose, InvoiceDetails } from '../../../core/models';
import { SalesService } from '../../../core/services/sales.service';
import { setup, textOf } from '../../../../testing/component-test';
import { HistoryPage } from './history.page';

const diesel: Hose = { id: 121, product: 'DIESEL', fuel: 'diesel', price: 11800 };
const details: InvoiceDetails = {
  client: { nit: '222222222222', name: 'CONSUMIDOR FINAL' }, saleType: 'pos', payment: 'Efectivo', paymentCode: 10, km: '', copies: 0
};

describe('HistoryPage', () => {
  const create = () => {
    const ctx = setup(HistoryPage);
    ctx.fixture.detectChanges();
    return { ...ctx, page: ctx.fixture.componentInstance, sales: TestBed.inject(SalesService) };
  };
  const cards = (el: HTMLElement) => Array.from(el.querySelectorAll('.card-hist')).map(c => textOf(c));

  beforeEach(() => localStorage.clear());

  it('sin ventas muestra "No hay ventas"', () => {
    const { fixture } = create();
    expect(textOf(fixture.nativeElement.querySelector('.empty'))).toBe('No hay ventas');
  });

  it('muestra las ventas de combustible terminadas, la más reciente primero', () => {
    const { fixture, sales } = create();
    const a = sales.authorizeFuel(diesel, 'AAA111', '2', 10);
    sales.complete(a.id, details);
    const b = sales.authorizeFuel(diesel, 'BBB222', '1', 50000);
    sales.complete(b.id, details);
    fixture.detectChanges();

    const list = cards(fixture.nativeElement);
    expect(list.length).toBe(2);
    expect(list[0]).toContain('Placa: BBB222');
    expect(list[0]).toContain('Valor Total: $ 50.000');
    expect(list[1]).toContain('Placa: AAA111');
    expect(list[1]).toContain('Volumen: 10');
    expect(list[1]).toContain('Manguera: 121');
  });

  it('no muestra las ventas que aún no se han facturado', () => {
    const { fixture, sales } = create();
    sales.authorizeFuel(diesel, 'AAA111', '1', 20000);
    fixture.detectChanges();

    expect(cards(fixture.nativeElement)).toEqual([]);
  });

  it('indica si cada venta está pendiente o sincronizada', () => {
    const { fixture, sales } = create();
    const a = sales.authorizeFuel(diesel, 'AAA111', '1', 20000);
    sales.complete(a.id, details);
    fixture.detectChanges();
    expect(cards(fixture.nativeElement)[0]).toContain('Pendiente de sincronizar');

    sales.markSynced(a.id);
    fixture.detectChanges();
    expect(cards(fixture.nativeElement)[0]).toContain('Sincronizada');
  });

  it('la pestaña Canastilla muestra las ventas de canastilla', () => {
    const { fixture, page, sales } = create();
    const fuel = sales.authorizeFuel(diesel, 'AAA111', '1', 20000);
    sales.complete(fuel.id, details);
    const basket = sales.createBasketSale([{ id: 'agua-1', name: 'Agua', price: 2000, tax: 0, qty: 3 }], 'DDD444', 6000);
    sales.complete(basket.id, details);

    (fixture.nativeElement.querySelectorAll('.tab')[1] as HTMLElement).click();
    fixture.detectChanges();

    expect(page.kind()).toBe('basket');
    const list = cards(fixture.nativeElement);
    expect(list.length).toBe(1);
    expect(list[0]).toContain('Placa: DDD444');
    expect(list[0]).toContain('Productos: 3');
    expect(list[0]).not.toContain('Manguera');
  });
});

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SAMPLE_BASKET } from '../../../../testing/basket-fixtures';
import { BasketProduct } from '../../../core/models';
import { BasketCatalogService } from '../../../core/services/basket-catalog.service';
import { BasketService } from '../../../core/services/basket.service';
import { SalesService } from '../../../core/services/sales.service';
import { fakeModal, setup, textOf } from '../../../../testing/component-test';
import { BasketPage } from './basket.page';

describe('BasketPage', () => {
  const catalog = {
    products: signal<BasketProduct[]>(SAMPLE_BASKET),
    notice: signal(''),
    error: signal(''),
    loading: signal(false),
    load: vi.fn()
  };

  const create = () => {
    const ctx = setup(BasketPage, [{ provide: BasketCatalogService, useValue: catalog }]);
    ctx.fixture.detectChanges();
    return { ...ctx, page: ctx.fixture.componentInstance, basket: TestBed.inject(BasketService) };
  };
  const productNames = (el: HTMLElement) => Array.from(el.querySelectorAll('.prod .nm')).map(n => textOf(n));

  beforeEach(() => {
    localStorage.clear();
    catalog.products.set(SAMPLE_BASKET);
    catalog.notice.set('');
    catalog.error.set('');
    catalog.loading.set(false);
    catalog.load.mockReset().mockResolvedValue(undefined);
  });

  it('al entrar carga la canastilla', () => {
    const { page } = create();

    page.ionViewWillEnter();

    expect(catalog.load).toHaveBeenCalledTimes(1);
  });

  it('muestra todos los productos con su precio con impuesto', () => {
    const { fixture } = create();

    expect(productNames(fixture.nativeElement)).toEqual(SAMPLE_BASKET.map(p => p.name));
    const first = fixture.nativeElement.querySelector('.prod .pr') as HTMLElement;
    expect(textOf(first)).toBe('$2.975'); // Agua 600ml: 2.500 + 19%
  });

  it('un producto agotado se ve como agotado y no se puede agregar', async () => {
    catalog.products.set([{ ...SAMPLE_BASKET[0], stock: 0, available: false }]);
    const { fixture, page, basket, stubs } = create();

    expect(textOf(fixture.nativeElement.querySelector('.prod.sold-out .pr'))).toBe('Agotado');
    await page.addProduct(catalog.products()[0]);

    expect(stubs.toast.presentToastError).toHaveBeenCalledWith('Agua 600ml está agotado');
    expect(stubs.modal.create).not.toHaveBeenCalled();
    expect(basket.lines()).toEqual([]);
  });

  it('muestra el aviso cuando se usa la canastilla guardada', () => {
    catalog.notice.set('Sin conexión. Mostrando la canastilla guardada.');
    const { fixture } = create();

    expect(textOf(fixture.nativeElement.querySelector('.notice'))).toBe('Sin conexión. Mostrando la canastilla guardada.');
  });

  it('si no hay productos, muestra el problema', () => {
    catalog.products.set([]);
    catalog.error.set('Tu canastilla aún no tiene productos. Créalos en FullSuit.');
    const { fixture } = create();

    expect(textOf(fixture.nativeElement.querySelector('.error'))).toBe('Tu canastilla aún no tiene productos. Créalos en FullSuit.');
  });

  it('filtra los productos al buscar', () => {
    const { fixture, basket } = create();

    basket.filter.set('agua');
    fixture.detectChanges();

    expect(productNames(fixture.nativeElement)).toEqual(['Agua 600ml', 'Agua destilada']);
  });

  it('avisa cuando la búsqueda no encuentra nada', () => {
    const { fixture, basket } = create();

    basket.filter.set('zzzz');
    fixture.detectChanges();

    expect(textOf(fixture.nativeElement.querySelector('.empty'))).toBe('No se encontraron Productos');
  });

  it('agrega un producto al carrito con la cantidad elegida', async () => {
    const { page, basket, stubs } = create();
    stubs.modal.create.mockResolvedValue(fakeModal('saved', 3));

    await page.addProduct(SAMPLE_BASKET[0]);

    expect(basket.lines()).toEqual([expect.objectContaining({ id: 'item-1', qty: 3 })]);
  });

  it('si se cancela la cantidad no agrega nada', async () => {
    const { page, basket, stubs } = create();
    stubs.modal.create.mockResolvedValue(fakeModal('cancel'));

    await page.addProduct(SAMPLE_BASKET[0]);

    expect(basket.lines()).toEqual([]);
  });

  it('muestra los totales del carrito', () => {
    const { fixture, basket } = create();
    basket.add(SAMPLE_BASKET[0], 2); // 2 x 2.500 = 5.000 + 19% = 950
    fixture.detectChanges();

    const totals = textOf(fixture.nativeElement.querySelector('.totals'));
    expect(totals).toContain('SUB TOTAL:$5.000');
    expect(totals).toContain('IMPUESTOS:$950');
    expect(totals).toContain('PRECIO TOTAL:$5.950');
  });

  it('no deja continuar con el carrito vacío', async () => {
    const { page, stubs } = create();

    await page.next();

    expect(stubs.toast.presentToastError).toHaveBeenCalledWith('Agrega al menos un producto');
    expect(stubs.modal.create).not.toHaveBeenCalled();
  });

  it('con la placa crea la venta, vacía el carrito y pasa a la factura', async () => {
    const { page, basket, stubs } = create();
    basket.add(SAMPLE_BASKET[0], 2);
    stubs.modal.create.mockResolvedValue(fakeModal('saved', 'XYZ987'));

    await page.next();

    const sale = TestBed.inject(SalesService).current();
    expect(sale).toMatchObject({ type: 'basket', plaque: 'XYZ987', total: 5950, status: 'open' });
    expect(sale?.items).toEqual([{ id: 'item-1', name: 'Agua 600ml', qty: 2, price: 2500, tax: 0.19 }]);
    expect(basket.lines()).toEqual([]);
    expect(stubs.nav.navigateForward).toHaveBeenCalledWith('/operator/invoice');
  });

  it('si se cancela la placa conserva el carrito', async () => {
    const { page, basket, stubs } = create();
    basket.add(SAMPLE_BASKET[0], 1);
    stubs.modal.create.mockResolvedValue(fakeModal('cancel'));

    await page.next();

    expect(basket.lines().length).toBe(1);
    expect(stubs.nav.navigateForward).not.toHaveBeenCalled();
  });
});

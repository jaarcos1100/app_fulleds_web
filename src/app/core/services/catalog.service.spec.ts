import { TestBed } from '@angular/core/testing';
import { CatalogService } from './catalog.service';

describe('CatalogService', () => {
  let catalog: CatalogService;

  beforeEach(() => {
    catalog = TestBed.inject(CatalogService);
  });

  it('entrega el aspecto de cada tipo de combustible (color e ícono)', () => {
    expect(catalog.fuel('diesel').color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(catalog.fuel('gasolina').img).toBe('gasoline.png');
    expect(catalog.fuel('urea').img).toBe('urea.png');
  });

  it('el cliente por defecto es el consumidor final', () => {
    expect(catalog.defaultClient().nit).toBe('222222222222');
  });

  it('ofrece tipos de venta y medios de pago', () => {
    expect(catalog.saleTypes.map(t => t.code)).toEqual(['pos', 'fe', 'cupo', 'cupo_libre']);
    expect(catalog.paymentOptions.some(p => p.code === 10)).toBe(true);
  });
});

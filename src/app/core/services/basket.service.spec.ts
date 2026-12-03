import { TestBed } from '@angular/core/testing';
import { BasketProduct } from '../models';
import { BasketService } from './basket.service';

const agua: BasketProduct = { id: 'a1', name: 'Agua', price: 2000, tax: 0.19 };
const cafe: BasketProduct = { id: 'a2', name: 'Café', price: 3000, tax: 0 };

describe('BasketService', () => {
  let basket: BasketService;

  beforeEach(() => {
    basket = TestBed.inject(BasketService);
  });

  it('agrega productos y suma la cantidad si ya estaba', () => {
    basket.add(agua, 2);
    basket.add(agua, 3);
    basket.add(cafe, 1);

    expect(basket.lines().length).toBe(2);
    expect(basket.lines().find(l => l.id === 'a1')?.qty).toBe(5);
  });

  it('calcula subtotal, impuestos y total', () => {
    basket.add(agua, 2); // 4.000 + 19% = 760
    basket.add(cafe, 1); // 3.000

    expect(basket.subtotal()).toBe(7000);
    expect(basket.taxes()).toBeCloseTo(760);
    expect(basket.total()).toBeCloseTo(7760);
  });

  it('no deja bajar la cantidad de 1', () => {
    basket.add(agua, 1);
    basket.decrease('a1');
    expect(basket.lines()[0].qty).toBe(1);

    basket.increase('a1');
    basket.decrease('a1');
    expect(basket.lines()[0].qty).toBe(1);
  });

  it('quita un producto', () => {
    basket.add(agua, 1);
    basket.add(cafe, 1);
    basket.remove('a1');
    expect(basket.lines().map(l => l.id)).toEqual(['a2']);
  });

  it('clear vacía el carrito y el filtro', () => {
    basket.add(agua, 1);
    basket.filter.set('ag');
    basket.clear();
    expect(basket.lines()).toEqual([]);
    expect(basket.filter()).toBe('');
    expect(basket.total()).toBe(0);
  });
});

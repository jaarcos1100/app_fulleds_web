import { Injectable, computed, signal } from '@angular/core';
import { BasketProduct, CartLine } from '../models';

/** Carrito de la canastilla. */
@Injectable({ providedIn: 'root' })
export class BasketService {
  readonly filter = signal('');
  readonly lines = signal<CartLine[]>([]);

  readonly subtotal = computed(() => this.lines().reduce((acc, l) => acc + l.price * l.qty, 0));
  readonly taxes = computed(() => this.lines().reduce((acc, l) => acc + l.price * l.qty * l.tax, 0));
  readonly total = computed(() => this.subtotal() + this.taxes());

  add(product: BasketProduct, qty: number): void {
    this.lines.update(list => {
      const existing = list.find(l => l.id === product.id);
      return existing
        ? list.map(l => (l.id === product.id ? { ...l, qty: l.qty + qty } : l))
        : [...list, { ...product, qty }];
    });
  }

  increase(id: string): void {
    this.lines.update(list => list.map(l => (l.id === id ? { ...l, qty: l.qty + 1 } : l)));
  }

  decrease(id: string): void {
    this.lines.update(list => list.map(l => (l.id === id && l.qty > 1 ? { ...l, qty: l.qty - 1 } : l)));
  }

  remove(id: string): void {
    this.lines.update(list => list.filter(l => l.id !== id));
  }

  clear(): void {
    this.lines.set([]);
    this.filter.set('');
  }
}

import { Component, computed, signal, inject } from '@angular/core';
import { SaleKind } from '../../../core/models';
import { SalesService } from '../../../core/services/sales.service';

@Component({
  selector: 'app-history',
  standalone: false,
  templateUrl: './history.page.html',
  styleUrl: './history.page.scss'
})
export class HistoryPage {
  sales = inject(SalesService);

  readonly kind = signal<SaleKind>('fuel');
  readonly list = computed(() => {
    this.sales.sales(); // se recalcula cuando cambian las ventas
    return this.sales.history(this.kind());
  });

  units(items: { qty: number }[] | undefined): number {
    return (items ?? []).reduce((acc, i) => acc + i.qty, 0);
  }
}

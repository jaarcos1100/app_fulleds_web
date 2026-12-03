import { Injectable } from '@angular/core';
import {
  MOCK_CLIENTS, MOCK_FUELS, PAYMENT_OPTIONS, SALE_TYPES
} from '../data/mock-catalog';
import {
  Client, FuelKey, FuelProduct, PaymentOption, SaleTypeOption
} from '../models';

/**
 * Catálogo de la estación: aspecto de los combustibles y cliente predeterminado.
 * Hoy devuelve datos de ejemplo (las islas vienen del backend: ver StationService; la canastilla, BasketCatalogService).
 */
@Injectable({ providedIn: 'root' })
export class CatalogService {
  readonly saleTypes: SaleTypeOption[] = SALE_TYPES;
  readonly paymentOptions: PaymentOption[] = PAYMENT_OPTIONS;

  /** Aspecto (color e ícono) de cada tipo de combustible. El nombre y el precio reales vienen de la manguera. */
  fuel(key: FuelKey): FuelProduct {
    return MOCK_FUELS[key];
  }

  /** Cliente predeterminado (consumidor final). Los demás clientes salen de ClientService. */
  defaultClient(): Client {
    return MOCK_CLIENTS[0];
  }
}

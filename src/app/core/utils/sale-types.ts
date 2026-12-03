import { Client, SaleTypeCode } from '../models';
import type { SaleRestriction } from '../api/restriction-api.service';

/** Documento del cliente varios (consumidor final): el servidor lo usa en las ventas POS sin cliente. */
export const FINAL_CONSUMER_NIT = '222222222222';

export const isFinalConsumer = (client?: Pick<Client, 'nit'>) => String(client?.nit ?? '').trim() === FINAL_CONSUMER_NIT;

const ALL_TYPES: SaleTypeCode[] = ['pos', 'fe', 'cupo', 'cupo_libre'];

/**
 * Tipos de venta que se le pueden hacer a un cliente. El cupo y el cupo libre son de clientes con cupo asignado, así que al
 * consumidor final (cliente varios) solo se le vende en POS o factura electrónica; es lo mismo que valida el servidor.
 * Si el cliente (o la placa) tiene una restricción, solo se le ofrece el tipo que ella obliga: factura electrónica, cupo o
 * cupo libre. El servidor no valida la restricción, así que la hace cumplir la app.
 */
export function allowedSaleTypes(client?: Pick<Client, 'nit'>, restriction?: SaleRestriction): SaleTypeCode[] {
  if (isFinalConsumer(client)) {
    return ['pos', 'fe'];
  }
  if (restriction?.typeSold === 'fe') {
    return ['fe'];
  }
  if (restriction?.typeSold === 'cupo') {
    return [restriction.isCupo ? 'cupo_libre' : 'cupo'];
  }
  return ALL_TYPES;
}

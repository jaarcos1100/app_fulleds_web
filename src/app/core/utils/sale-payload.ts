import { Sale, SaleTypeCode } from '../models';

/** Lo que llevan en común las ventas de combustible y de canastilla del islero. */
interface SaleBodyBase {
  /** Id de la venta en el equipo: el servidor lo guarda y, si llega repetido, devuelve la venta ya registrada. */
  client_sale_id: string;
  type_sale: 'POS' | 'ELECTRONICA' | 'CUPO' | 'CUPO_LIBRE';
  isle: string;
  type_pay: string;
  /** `_id` del cliente. Sin él, el servidor usa el cliente varios (solo en POS). */
  client?: string;
  plaque: string;
  mileage?: string;
  /** `client_id` con que se abrió el turno de la venta: el servidor la liga a ese turno aunque ya esté cerrado. */
  shift_client_id?: string;
}

/** Cuerpo de `POST /station/sales/isle/:idOrganization` (módulo station del backend FullSuit). */
export interface IsleSaleBody extends SaleBodyBase {
  pump: string;
  hose: string;
  /** Solo uno de `volume` o `total_value`. */
  volume?: number;
  total_value?: number;
}

/**
 * Cuerpo de `POST /station/canastilla/:idOrganization/sales`. El valor sale de cada artículo en el servidor (no se
 * envía) y `item` es el `_id` del artículo de la canastilla, el mismo que entrega el catálogo.
 */
export interface BasketSaleBody extends SaleBodyBase {
  items: { item: string; quantity: number }[];
}

const SALE_TYPES: Record<string, SaleBodyBase['type_sale']> = { pos: 'POS', fe: 'ELECTRONICA', cupo: 'CUPO', cupo_libre: 'CUPO_LIBRE' };

/** Las ventas a cupo y a cupo libre se hacen siempre con conexión: el servidor valida el cliente, la placa y el cupo. */
export const isQuotaType = (type?: SaleTypeCode) => type === 'cupo' || type === 'cupo_libre';

/** Medios de pago de la app (código DIAN) → los del servidor. */
const PAY_TYPES: Record<number, string> = {
  10: 'EFECTIVO',
  48: 'TARJETA_CREDITO',
  49: 'TARJETA_DEBITO',
  30: 'TRANSFERENCIA',
  20: 'CHEQUE'
};

/** Id de un documento de MongoDB: lo que el servidor espera como `_id` de un artículo. */
const OBJECT_ID = /^[a-f\d]{24}$/i;

/** Un cliente creado en el equipo y aún sin subir no existe en el servidor: su venta espera a que se suba. */
export const usesLocalClient = (sale: Sale) => !!sale.client?.id?.startsWith('local-');

/** Lo común de ambas ventas, o null si falta algo que el servidor necesita. */
function baseBody(sale: Sale): SaleBodyBase | null {
  const type = sale.saleType ? SALE_TYPES[sale.saleType] : undefined;
  const pay = sale.paymentCode !== undefined ? PAY_TYPES[sale.paymentCode] : undefined;
  if (!type || !pay || !sale.isleKey || !sale.plaque) {
    return null;
  }
  const body: SaleBodyBase = {
    client_sale_id: sale.id,
    type_sale: type,
    isle: sale.isleKey,
    type_pay: pay,
    plaque: sale.plaque.trim().toUpperCase()
  };
  if (sale.shiftId) {
    body.shift_client_id = sale.shiftId;
  }
  if (sale.client?.id && !usesLocalClient(sale)) {
    body.client = sale.client.id;
  }
  const mileage = sale.km?.trim();
  if (mileage) {
    body.mileage = mileage;
  }
  return body;
}

/**
 * Arma lo que se envía al servidor para una venta de combustible terminada: la isla, el surtidor y la manguera, el
 * cliente y la placa (siempre), el medio de pago y el valor o el volumen. Devuelve null si a la venta le faltan datos
 * que el servidor necesita (por ejemplo, se hizo en una isla de ejemplo, sin identificadores del servidor).
 */
export function isleSaleBody(sale: Sale): IsleSaleBody | null {
  const base = baseBody(sale);
  if (sale.type !== 'fuel' || !base || !sale.pumpKey || !sale.hoseKey) {
    return null;
  }
  const body: IsleSaleBody = { ...base, pump: sale.pumpKey, hose: sale.hoseKey };
  // Por dinero se cobra exactamente ese valor; en Full y por volumen, el volumen despachado.
  if (sale.mode === '1') {
    body.total_value = sale.total;
  } else {
    body.volume = sale.volume;
  }
  return body;
}

/**
 * Arma lo que se envía al servidor para una venta de canastilla terminada: la isla del turno, los artículos con su
 * cantidad, el cliente, la placa y el medio de pago. Devuelve null si faltan datos que el servidor necesita (por
 * ejemplo, productos que no vienen del servidor).
 */
export function basketSaleBody(sale: Sale): BasketSaleBody | null {
  const base = baseBody(sale);
  const items = sale.items;
  if (sale.type !== 'basket' || !base || !items?.length || items.some(line => !OBJECT_ID.test(line.id) || !(line.qty > 0))) {
    return null;
  }
  return { ...base, items: items.map(line => ({ item: line.id, quantity: line.qty })) };
}

/** El cuerpo que corresponde a la venta, sea de combustible o de canastilla. */
export const saleBody = (sale: Sale): IsleSaleBody | BasketSaleBody | null =>
  sale.type === 'basket' ? basketSaleBody(sale) : isleSaleBody(sale);

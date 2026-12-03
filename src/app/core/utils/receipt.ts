import { environment } from '../../../environments/environment';
import { Invoice, InvoiceDetails, Sale, SaleTypeCode } from '../models';
import { BonusConfig, PrintProfile, Receipt, ReceiptHeader, ReceiptKind, ReceiptResolution } from '../models/receipt';
import { FINAL_CONSUMER_NIT, isFinalConsumer } from './sale-types';

const KIND: Record<SaleTypeCode, ReceiptKind> = { pos: 1, fe: 2, cupo: 3, cupo_libre: 4 };

/**
 * Dirección del QR del recibo: la página pública de la factura en FullSuit (`environment.invoiceQrUrl`, distinta en
 * pruebas y en producción) + el `idUuidQr` de la venta, igual que el QR del front de FullSuit (`Global.qrUrl`). No el PDF:
 * el cliente debe ver el detalle de la factura. (La ruta de FullEDS, `/facturacion-electronica/factura/`, ya no existe.)
 */
export function invoicePageUrl(qrId: string): string {
  return environment.invoiceQrUrl + encodeURIComponent(qrId);
}

/** El consumidor final se imprime con su dígito de verificación, como en FullEDS. */
export const FINAL_CONSUMER_DOCUMENT = `${FINAL_CONSUMER_NIT}-7`;

export interface ReceiptInput {
  sale: Sale;
  details: Pick<InvoiceDetails, 'client' | 'saleType' | 'km'>;
  /** Nombre del islero que atendió. */
  islero: string;
  /** Datos de la estación y la resolución; sin ellos el recibo sale con lo que tenga la venta. */
  profile?: PrintProfile;
  /** Factura que el servidor ya asignó; sin ella, un POS o una factura electrónica sale como comprobante provisional. */
  invoice?: Invoice;
  /** Copia sin validez para el administrador. */
  copy?: boolean;
  /** La factura es a crédito (vale). */
  isVale?: boolean;
  /** Cupo que le queda al cliente después de la venta. */
  credit?: number;
  /** Puntos de la venta y acumulados de la placa. */
  points?: { sale: number; accumulated: number };
}

/**
 * Quita las comas: el SDK del datáfono delega la impresión a otra app que parte cada línea por comas, así que una coma
 * dentro de un nombre o una dirección corta el texto ahí mismo.
 */
export function cleanReceiptText(text: string | undefined | null): string {
  return String(text ?? '').replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Fecha como aaaa-m-d (sin ceros) y hora de 24 horas, como el recibo de FullEDS. */
function dateParts(time: number): { fecha: string; hora: string } {
  const date = new Date(time);
  return {
    fecha: `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`,
    hora: `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  };
}

function headerOf(profile: PrintProfile | undefined): ReceiptHeader {
  const station = profile?.station;
  return {
    ti: 'ESTACION DE SERVICIO',
    na: cleanReceiptText(station?.name),
    ...(station?.nit ? { ni: cleanReceiptText(station.nit) } : {}),
    ...(station?.location ? { m: cleanReceiptText(station.location) } : {}),
    ...(station?.address ? { d: cleanReceiptText(station.address) } : {}),
    ...(station?.phone ? { te: cleanReceiptText(station.phone) } : {}),
    ...(station?.email ? { e: cleanReceiptText(station.email) } : {})
  };
}

/** "AAAA-MM-DD" → "aaaa-m-d", como imprime FullEDS la fecha de la resolución. */
function resolutionDate(value: string): string {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(value);
  return match ? `${match[1]}-${Number(match[2])}-${Number(match[3])}` : value;
}

/**
 * El número de la factura ya viene con el prefijo ("P1FE50"), pero el recibo lo imprime como prefijo de la resolución +
 * número (así lo hace el plugin del datáfono): se le quita el prefijo para que no salga dos veces ("P1FEP1FE50").
 */
function withoutPrefix(number: string, prefix: string | undefined): string {
  return prefix && number.startsWith(prefix) && number.length > prefix.length ? number.slice(prefix.length) : number;
}

function resolutionOf(resolution: ReceiptResolution): NonNullable<Receipt['data']['res']> {
  return {
    numero: cleanReceiptText(resolution.number),
    pre: cleanReceiptText(resolution.prefix),
    rango: `${resolution.rangeInitial} a la ${resolution.rangeFinal}`,
    fecha: resolutionDate(resolution.validFrom)
  };
}

/**
 * Bono de fidelización que alcanza la venta, con la misma regla del backend (`station/bonus`):
 *  - combustible: de las reglas cuyo monto la venta alcanza, la de mayor monto;
 *  - canastilla: la venta que supera el valor configurado imprime un bono.
 * Se calcula en el equipo porque el recibo se imprime antes de que la venta llegue al servidor (y sin conexión).
 */
export function bonusFor(sale: Sale, bonus: BonusConfig | undefined): { title: string; copies: number } | undefined {
  if (!bonus) {
    return undefined;
  }
  if (sale.type === 'basket') {
    return bonus.basket.enabled && sale.total > bonus.basket.value ? { title: '', copies: 1 } : undefined;
  }
  if (!bonus.fuel.enabled) {
    return undefined;
  }
  const rule = bonus.fuel.rules
    .filter(item => sale.total >= item.amount)
    .sort((a, b) => b.amount - a.amount)[0];
  return rule ? { title: cleanReceiptText(rule.title), copies: rule.copies } : undefined;
}

function productsOf(sale: Sale): Receipt['prod'] {
  if (sale.type === 'basket') {
    return (sale.items ?? []).map(item => ({ n: cleanReceiptText(item.name), p: item.price, c: item.qty, v: item.price * item.qty }));
  }
  return [{ n: cleanReceiptText(sale.product), p: sale.price ?? 0, c: sale.volume ?? 0, v: sale.total }];
}

/**
 * Impuesto de la venta en pesos, como lo calcula el backend de la app original: en canastilla, el de cada artículo (precio ×
 * cantidad × tarifa); el combustible no lleva impuestos.
 */
export function saleTaxOf(sale: Sale): number {
  if (sale.type !== 'basket') {
    return 0;
  }
  const tax = (sale.items ?? []).reduce((acc, item) => acc + item.price * item.qty * (item.tax ?? 0), 0);
  return Math.max(0, Math.min(Math.round(tax), sale.total));
}

/**
 * Arma el recibo de una venta con lo que hay en el equipo. Como en la app original, el subtotal va sin impuesto y el total
 * es el subtotal más el impuesto (solo la canastilla lleva impuesto); no hay retenciones. Sin número de factura (venta sin
 * conexión) un POS o una factura electrónica sale como comprobante provisional: la factura se emite al sincronizar.
 */
export function buildReceipt(input: ReceiptInput): Receipt {
  const { sale, details, profile, invoice } = input;
  const tipo = KIND[details.saleType];
  const number = invoice?.number ?? '';
  // la resolución con que el servidor numeró la factura manda sobre la guardada en el equipo
  const saved = tipo === 1 ? profile?.resolutions?.pos : tipo === 2 ? profile?.resolutions?.fe : undefined;
  const resolution = tipo === 1 || tipo === 2 ? invoice?.resolution ?? saved : undefined;
  const km = Number(details.km);
  const when = dateParts(sale.doneAt ?? sale.at);
  const consumer = isFinalConsumer(details.client);
  const points = input.points ?? invoice?.points;
  // el bono solo va en el original: la copia es para el administrador
  const bonus = input.copy ? undefined : bonusFor(sale, profile?.bonus);
  const imp = saleTaxOf(sale);

  return {
    entity: 'recibo',
    method: 'CREATE',
    tipo,
    copia: input.copy ? 1 : 0,
    is_vale: input.isVale ? 1 : 0,
    provisional: (tipo === 1 || tipo === 2) && !number,
    ...(invoice?.qrId && !input.copy ? { url: invoicePageUrl(invoice.qrId) } : {}),
    data: {
      o: headerOf(profile),
      ...(resolution ? { res: resolutionOf(resolution) } : {}),
      general: { numero: cleanReceiptText(withoutPrefix(number, resolution?.prefix)), ...when },
      cli: {
        n: cleanReceiptText(details.client.name),
        d: consumer ? FINAL_CONSUMER_DOCUMENT : cleanReceiptText(details.client.nit),
        ...(input.credit !== undefined && !consumer ? { c: input.credit } : {})
      },
      veh: { p: cleanReceiptText(sale.plaque), k: Number.isFinite(km) && km > 0 ? km : 0 }
    },
    isla: sale.island,
    posicion: sale.hose ?? 0,
    prod: productsOf(sale),
    sub_total: sale.total - imp,
    imp,
    ret: 0,
    total: sale.total,
    ...(points ? { pun: { ven: points.sale, acu: points.accumulated } } : {}),
    islero: cleanReceiptText(input.islero).toUpperCase(),
    ...(bonus ? { efp: 1 as const, efpTitle: bonus.title, efpCopies: bonus.copies } : {})
  };
}

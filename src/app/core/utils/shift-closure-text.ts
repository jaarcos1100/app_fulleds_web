import { ReceiptLine } from '../models/receipt';
import { formatReceiptMoney } from './receipt-text';

/**
 * Ticket de cierre de turno tal como lo entrega el backend al cerrar (`ticket` de `station/shift/close`, ver ticket.js):
 * `{ body: { shift: { id_shift }, data: { gen, surt, Tven, Tcan, Tdesc, islero, Tpago } } }`.
 */
interface ClosureHose { pro?: unknown; i?: unknown; f?: unknown; p?: unknown }
interface ClosureSide { man?: ClosureHose[] }
interface ClosurePump { id?: unknown; c1?: ClosureSide; c2?: ClosureSide }
interface ClosurePayment { method?: unknown; total?: unknown }
interface ClosureTicket {
  body?: {
    shift?: { id_shift?: unknown };
    data?: {
      gen?: { ini?: unknown; fin?: unknown; isl?: unknown };
      surt?: ClosurePump[];
      Tven?: unknown;
      Tcan?: unknown;
      Tdesc?: unknown;
      islero?: unknown;
      Tpago?: ClosurePayment[];
    };
  };
}

const num = (value: unknown): number => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};
const str = (value: unknown): string => (value === undefined || value === null ? '' : String(value));
/** Galones con hasta 3 decimales, truncados (como el plugin: "#.###" redondeando hacia abajo). */
const gallons = (value: number): string => String(Math.trunc(value * 1000) / 1000);

/**
 * Las líneas del ticket de cierre, en el mismo orden y con los mismos textos que imprime el plugin del datáfono
 * (`printShiftClosureTicket` en `dataphonePlugin.java`), para imprimirlo en la impresora Bluetooth. Un ticket incompleto se
 * imprime con lo que traiga; uno sin `body.data` no tiene nada que imprimir (devuelve []).
 */
export function shiftClosureLines(ticket: unknown): ReceiptLine[] {
  const body = (ticket as ClosureTicket | null | undefined)?.body;
  const data = body?.data;
  if (!data) {
    return [];
  }
  const lines: ReceiptLine[] = [];
  const center = (text: string, big = false) => lines.push({ text, align: 'center', ...(big ? { big } : {}) });
  const left = (text: string, big = false) => lines.push({ text, align: 'left', ...(big ? { big } : {}) });
  const blank = () => center('');

  center('Sistema de impresion');
  center('y Facturacion Electronica');
  center('FULL COLOMBIA SAS');
  center('Telefono: 320 382 1500');
  center('fullcolombiasas@gmail.com');
  blank();
  center('CIERRE DE TURNOS', true);
  blank();
  left('CIERRE DE TURNO No:');
  left(str(body?.shift?.id_shift));
  left(`Inicio : ${str(data.gen?.ini)}`);
  left(`Final  : ${str(data.gen?.fin)}`);
  blank();
  left(`ISLA ${Math.trunc(num(data.gen?.isl))}`);

  for (const pump of Array.isArray(data.surt) ? data.surt : []) {
    blank();
    left(`POSICION : ${Math.trunc(num(pump?.id))}`);
    for (const side of [pump?.c1, pump?.c2]) {
      for (const hose of Array.isArray(side?.man) ? side!.man! : []) {
        const initial = num(hose?.i);
        const final = num(hose?.f);
        const sold = final - initial;
        const price = num(hose?.p);
        blank();
        left(`PRODUCTO : ${str(hose?.pro)}`);
        left(`Vol. Inicial : ${gallons(initial)}`);
        left(`Vol. Final   : ${gallons(final)}`);
        left(`Venta (GAL) : ${gallons(sold)}`);
        left(`P/G         : $${formatReceiptMoney(price)}`);
        left(`Venta (Pesos): $${formatReceiptMoney(sold * price)}`);
      }
    }
  }

  const fuel = num(data.Tven);
  const basket = num(data.Tcan);
  blank();
  left(`VENTA CANASTILLA : $${formatReceiptMoney(basket)}`);
  left(`VENTA COMBUSTIBLE : $${formatReceiptMoney(fuel)}`);
  blank();
  left(`VENTA TOTAL : $${formatReceiptMoney(fuel + basket)}`, true);
  left(`DESCUENTO APLICADO : $${formatReceiptMoney(num(data.Tdesc))}`);
  blank();

  if (Array.isArray(data.Tpago)) {
    center('DESGLOSE POR MEDIO DE PAGO');
    let paid = 0;
    for (const payment of data.Tpago) {
      const total = Math.trunc(num(payment?.total));
      paid += total;
      left(`${str(payment?.method)} : $${total}`);
    }
    left(`TOTAL PAGADO : $${paid}`);
    blank();
  }

  center(str(data.islero));
  center('FIN DE CORTE.');
  blank();
  center('Hecho por FULL COLOMBIA SAS');
  return lines;
}

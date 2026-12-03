import { Receipt, ReceiptLine } from '../models/receipt';
import { FINAL_CONSUMER_DOCUMENT } from './receipt';

/** Valor con separador de miles (espacio) y dos decimales con punto, como lo imprime el plugin: 1 234 567.89 */
export function formatReceiptMoney(value: number): string {
  const [integer, decimals] = Math.abs(value).toFixed(2).split('.');
  return `${value < 0 ? '-' : ''}${integer.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}.${decimals}`;
}

const SEPARATOR = '------------------------';
const COPY_SEPARATOR = '-----COPIA NO VALIDA----';

/**
 * Las líneas del recibo, en el mismo orden y con los mismos textos que imprime el plugin del datáfono (ver `print` en
 * `dataphonePlugin.java`). Sirve para mostrarlo en pantalla y, más adelante, para mandarlo a la impresora.
 */
export function receiptLines(receipt: Receipt): ReceiptLine[] {
  const lines: ReceiptLine[] = [];
  const copy = receipt.copia === 1;
  const center = (text: string, big = false) => lines.push({ text, align: 'center', ...(big ? { big } : {}) });
  const left = (text: string, big = false) => lines.push({ text, align: 'left', ...(big ? { big } : {}) });
  const blank = () => center('');
  /** Separador que solo se dibuja en la copia; en el original es un renglón en blanco. */
  const softBreak = () => (copy ? center(COPY_SEPARATOR) : blank());
  const consumer = receipt.data.cli.d === FINAL_CONSUMER_DOCUMENT;
  const { o, res, general, cli, veh } = receipt.data;

  if (!copy) {
    center(o.ti, true);
    center(o.na);
    if (o.ni) center(`NIT: ${o.ni}`);
    if (o.te) center(`Teléfono: ${o.te}`);
    if (o.d) center(o.d);
    if (o.m) center(o.m);
    if (o.e) center(o.e);
  } else {
    center('COPIA PARA ADMIN EDS Y CONTROL DE FLOTAS');
  }

  if (res && (receipt.tipo === 1 || receipt.tipo === 2)) {
    softBreak();
    center(receipt.tipo === 1 ? 'Resolución POS' : 'Resolución Electrónica');
    center(res.numero);
    center(res.rango);
    center(res.fecha);
  } else if (receipt.tipo === 3) {
    blank();
    center('Comprobante de venta cupo');
    blank();
  } else if (receipt.tipo === 4) {
    blank();
    center('Comprobante de venta cupo libre');
    blank();
  }

  if (!consumer && receipt.is_vale === 1) {
    blank();
    center('*** VENTA CREDITO ***');
  }

  if (general.numero) {
    center(`${res?.pre ?? ''}${general.numero}`);
  }
  left(`Fecha: ${general.fecha}`);
  left(`Hora: ${general.hora}`);

  if (receipt.provisional) {
    blank();
    center('COMPROBANTE PROVISIONAL', true);
    center('La factura se emite al sincronizar');
  }

  softBreak();
  left('Cliente: ');
  center(cli.n);
  left(`Nit: ${cli.d}`);
  if (veh) {
    left(`Placa: ${veh.p}`);
    if (veh.k > 0) left(`KM: ${Math.trunc(veh.k)}`);
  }

  softBreak();
  left(`Isla     : ${receipt.isla}`);
  left(`Posición : ${receipt.posicion}`);
  for (const product of receipt.prod) {
    left(`Producto : ${product.n}`);
    left(`Precio   : ${formatReceiptMoney(product.p)}`);
    left(`Cantidad : ${formatReceiptMoney(product.c)}`);
    left(`Venta    : $${formatReceiptMoney(product.v)}`);
  }

  softBreak();
  left(`Subtotal : $${formatReceiptMoney(receipt.sub_total)}`);
  left(`Impuestos: $${formatReceiptMoney(receipt.imp)}`);
  left(`Retención: $${formatReceiptMoney(receipt.ret)}`);
  left(`Total    : $${formatReceiptMoney(receipt.total)}`, true);

  if (!consumer && cli.c !== undefined) {
    blank();
    left(`Cupo : $${Math.trunc(cli.c)}`);
  }

  if (!consumer && receipt.pun) {
    softBreak();
    left(`Puntos :${Math.trunc(receipt.pun.ven)}`);
    left(`Puntos acumulados :${Math.trunc(receipt.pun.acu)}`);
  }

  blank();
  center(SEPARATOR);
  blank();
  if (consumer) {
    center('AUN NO ERES CLIENTE EDS');
    center('Regístrate y acumula puntos');
  }
  left(`Atendido por: ${receipt.islero}`);
  blank();

  if (copy) {
    blank();
    center(COPY_SEPARATOR);
    blank();
    center('ESTA COPIA NO TIENE VALIDEZ');
    center('EXCLUSIVO USO ADMIN Y CONTROL DE FLOTAS');
    blank();
    center(COPY_SEPARATOR);
    blank();
  }

  if (!copy && receipt.url) {
    lines.push({ text: '[ QR de la factura ]', align: 'center', qr: receipt.url });
  }

  center('ESTACION 100% COLOMBIANA');
  center('GRACIAS POR SU COMPRA');
  center('SISTEMA POR FULL COLOMBIA SAS');
  center('NIT: 901402077');

  if (copy) {
    blank();
    blank();
    blank();
    center('Firma:__________________');
  }

  // ticket (bono) de fidelización: solo en el original, tantos como diga la regla
  if (receipt.efp === 1 && !copy) {
    const title = (receipt.efpTitle || 'PLAN FIDELIZACION-BONO').toUpperCase();
    for (let n = 0; n < Math.max(1, receipt.efpCopies ?? 1); n++) {
      blank();
      center(SEPARATOR);
      center(`*${title}*`, true);
      blank();
      left(`Cliente  : ${cli.n}`);
      left(`Nit      : ${cli.d}`);
      left(`Fecha    : ${general.fecha}`);
      left(`Hora     : ${general.hora}`);
      for (const product of receipt.prod) {
        left(`Cantidad : ${formatReceiptMoney(product.c)}`);
      }
      if (receipt.pun) {
        left(`Puntos :${Math.trunc(receipt.pun.ven)}`);
        left(`Puntos acumulados :${Math.trunc(receipt.pun.acu)}`);
      }
      blank();
      center(`Atendido por: ${receipt.islero}`);
      blank();
      blank();
      blank();
      left('Firma:________________');
      left('*Aplica términos y condiciones acepto el tratamiento de datos e inclusion a programa fidelizacion.');
      center('*BONO NO ACUMULABLE*');
    }
  }
  return lines;
}

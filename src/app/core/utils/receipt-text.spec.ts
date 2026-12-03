import { Sale } from '../models';
import { PrintProfile } from '../models/receipt';
import { buildReceipt, ReceiptInput } from './receipt';
import { formatReceiptMoney, receiptLines } from './receipt-text';

const profile: PrintProfile = {
  station: { name: 'Estación Norte', nit: '900123456-7', location: 'Bogotá - Cundinamarca', address: 'Calle 1 # 2-3', phone: '3001234567' },
  resolutions: { pos: { number: '18764000001', prefix: 'POS', rangeInitial: 1, rangeFinal: 5000, validFrom: '2026-01-01' } },
  bonus: { fuel: { enabled: true, rules: [{ title: 'Bono lavado', amount: 50000, copies: 2 }] }, basket: { enabled: false, value: 0 } }
};

const sale: Sale = {
  id: 's1', type: 'fuel', product: 'DIESEL', plaque: 'ABC123', total: 20000, status: 'open', synced: false,
  at: new Date(2026, 10, 5, 9, 7).getTime(), island: 2, hose: 121, price: 10000, volume: 2
};
const client = { id: 'c1', nit: '900123456', name: 'TRANSPORTES DEL SUR' };
const consumer = { id: 'srv', nit: '222222222222', name: 'CONSUMIDOR FINAL' };

const textOf = (input: Partial<ReceiptInput> = {}): string[] =>
  receiptLines(buildReceipt({ sale, details: { client, saleType: 'pos', km: '1500' }, islero: 'Ana', profile, ...input })).map(line => line.text);

describe('formatReceiptMoney', () => {
  it('separa los miles con espacio y deja dos decimales con punto', () => {
    expect(formatReceiptMoney(1234567.891)).toBe('1 234 567.89');
    expect(formatReceiptMoney(20000)).toBe('20 000.00');
    expect(formatReceiptMoney(0)).toBe('0.00');
    expect(formatReceiptMoney(999)).toBe('999.00');
  });
});

describe('receiptLines', () => {
  it('el original lleva el encabezado de la estación, la resolución, el cliente, la placa y los totales', () => {
    const lines = textOf({ invoice: { number: '77' } });

    expect(lines).toEqual(expect.arrayContaining([
      'ESTACION DE SERVICIO', 'Estación Norte', 'NIT: 900123456-7', 'Teléfono: 3001234567', 'Calle 1 # 2-3', 'Bogotá - Cundinamarca',
      'Resolución POS', '18764000001', '1 a la 5000', '2026-1-1', 'POS77',
      'Fecha: 2026-11-5', 'Hora: 09:07',
      'Cliente: ', 'TRANSPORTES DEL SUR', 'Nit: 900123456', 'Placa: ABC123', 'KM: 1500',
      'Isla     : 2', 'Posición : 121', 'Producto : DIESEL', 'Precio   : 10 000.00', 'Cantidad : 2.00', 'Venta    : $20 000.00',
      'Subtotal : $20 000.00', 'Impuestos: $0.00', 'Retención: $0.00', 'Total    : $20 000.00',
      'Atendido por: ANA', 'GRACIAS POR SU COMPRA'
    ]));
    expect(lines).not.toContain('COMPROBANTE PROVISIONAL');
    expect(lines).not.toContain('COPIA PARA ADMIN EDS Y CONTROL DE FLOTAS');
  });

  it('sin número de factura dice que es un comprobante provisional y que la factura se emite al sincronizar', () => {
    const lines = textOf();

    expect(lines).toContain('COMPROBANTE PROVISIONAL');
    expect(lines).toContain('La factura se emite al sincronizar');
  });

  it('la copia no lleva el encabezado, dice que no tiene validez y deja la firma', () => {
    const lines = textOf({ copy: true, invoice: { number: '77' } });

    expect(lines).toContain('COPIA PARA ADMIN EDS Y CONTROL DE FLOTAS');
    expect(lines).toContain('-----COPIA NO VALIDA----');
    expect(lines).toContain('ESTA COPIA NO TIENE VALIDEZ');
    expect(lines).toContain('Firma:__________________');
    expect(lines).not.toContain('ESTACION DE SERVICIO');
  });

  it('el cupo y el cupo libre dicen qué comprobante es y no llevan resolución', () => {
    expect(textOf({ details: { client, saleType: 'cupo', km: '' } })).toContain('Comprobante de venta cupo');
    expect(textOf({ details: { client, saleType: 'cupo_libre', km: '' } })).toContain('Comprobante de venta cupo libre');
    expect(textOf({ details: { client, saleType: 'cupo', km: '' } })).not.toContain('Resolución POS');
  });

  it('el consumidor final invita a registrarse y no lleva cupo ni puntos', () => {
    const lines = textOf({ details: { client: consumer, saleType: 'pos', km: '' }, credit: 5000, points: { sale: 20, accumulated: 340 } });

    expect(lines).toContain('Nit: 222222222222-7');
    expect(lines).toContain('AUN NO ERES CLIENTE EDS');
    expect(lines).toContain('Regístrate y acumula puntos');
    expect(lines.some(line => line.startsWith('Cupo'))).toBe(false);
    expect(lines.some(line => line.startsWith('Puntos'))).toBe(false);
  });

  it('un cliente registrado lleva su cupo y sus puntos cuando se conocen', () => {
    const lines = textOf({ credit: 80000.9, points: { sale: 20, accumulated: 340 } });

    expect(lines).toContain('Cupo : $80000');
    expect(lines).toContain('Puntos :20');
    expect(lines).toContain('Puntos acumulados :340');
  });

  it('una factura a crédito lo avisa', () => {
    expect(textOf({ isVale: true })).toContain('*** VENTA CREDITO ***');
    expect(textOf()).not.toContain('*** VENTA CREDITO ***');
  });

  it('el QR de la factura solo va en el original', () => {
    const invoice = { number: '77', pdfUrl: 'https://f.co/77.pdf', qrId: 'uuid-77' };

    expect(textOf({ invoice })).toContain('[ QR de la factura ]');
    // la impresora Bluetooth dibuja el QR con la dirección de la factura
    const lines = receiptLines(buildReceipt({ sale, details: { client, saleType: 'pos', km: '' }, islero: 'Ana', profile, invoice }));
    expect(lines.find(line => line.qr)).toEqual({ text: '[ QR de la factura ]', align: 'center', qr: 'https://www.fullsuit.co/app-test/#/f/uuid-77' });
    expect(textOf({ invoice, copy: true })).not.toContain('[ QR de la factura ]');
  });

  it('el total y el título van en letra grande', () => {
    const lines = receiptLines(buildReceipt({ sale, details: { client, saleType: 'pos', km: '' }, islero: 'Ana', profile }));

    expect(lines.find(line => line.text.startsWith('Total'))?.big).toBe(true);
    expect(lines.find(line => line.text === 'ESTACION DE SERVICIO')?.big).toBe(true);
  });

  it('la venta que alcanza el bono lo imprime al final, tantas veces como diga la regla y solo en el original', () => {
    const big = { ...sale, total: 60000 };
    const original = receiptLines(buildReceipt({ sale: big, details: { client, saleType: 'pos', km: '' }, islero: 'Ana', profile })).map(l => l.text);
    const copy = receiptLines(buildReceipt({ sale: big, details: { client, saleType: 'pos', km: '' }, islero: 'Ana', profile, copy: true })).map(l => l.text);

    expect(original.filter(line => line === '*BONO LAVADO*')).toHaveLength(2);
    expect(original).toContain('*BONO NO ACUMULABLE*');
    expect(original.indexOf('*BONO LAVADO*')).toBeGreaterThan(original.indexOf('GRACIAS POR SU COMPRA'));
    expect(copy).not.toContain('*BONO LAVADO*');
    expect(textOf()).not.toContain('*BONO NO ACUMULABLE*');
  });

  it('ninguna línea lleva comas: el SDK del datáfono las usa para partir el texto', () => {
    const lines = textOf({ details: { client: { ...client, name: 'PÉREZ, JUAN' }, saleType: 'pos', km: '' } });

    expect(lines.some(line => line.includes(','))).toBe(false);
  });
});

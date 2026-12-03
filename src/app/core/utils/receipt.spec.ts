import { Sale } from '../models';
import { BonusConfig, PrintProfile } from '../models/receipt';
import { bonusFor, buildReceipt, cleanReceiptText, FINAL_CONSUMER_DOCUMENT, saleTaxOf } from './receipt';
import { receiptLines } from './receipt-text';

const profile: PrintProfile = {
  station: { name: 'Estación Norte, S.A.S.', nit: '900123456-7', location: 'Bogotá - Cundinamarca', address: 'Calle 1, # 2-3', phone: '3001234567' },
  resolutions: {
    pos: { number: '18764000001', prefix: 'POS', rangeInitial: 1, rangeFinal: 5000, validFrom: '2026-01-01', validUntil: '2027-01-01' },
    fe: { number: '18764000002', prefix: 'FE', rangeInitial: 1, rangeFinal: 900, validFrom: '2026-02-01' }
  }
};

const bonus = (changes: Partial<BonusConfig> = {}): BonusConfig => ({
  fuel: { enabled: true, rules: [{ title: 'BONO LAVADO', amount: 10000, copies: 1 }, { title: 'BONO CAFE', amount: 50000, copies: 2 }] },
  basket: { enabled: false, value: 0 },
  ...changes
});

const fuelSale = (changes: Partial<Sale> = {}): Sale => ({
  id: 's1', type: 'fuel', product: 'DIESEL', plaque: 'ABC123', total: 20000, status: 'open', synced: false,
  at: new Date(2026, 10, 5, 9, 7).getTime(), island: 2, hose: 121, price: 10000, volume: 2, ...changes
});

const client = { id: 'c1', nit: '900123456', name: 'TRANSPORTES DEL SUR' };
const consumer = { id: 'srv', nit: '222222222222', name: 'CONSUMIDOR FINAL' };

describe('buildReceipt', () => {
  it('arma el recibo de una venta de combustible con lo que hay en el equipo', () => {
    const receipt = buildReceipt({
      sale: fuelSale(), details: { client, saleType: 'pos', km: '1500' }, islero: 'Ana Pérez', profile
    });

    expect(receipt).toMatchObject({
      entity: 'recibo', method: 'CREATE', tipo: 1, copia: 0, is_vale: 0,
      isla: 2, posicion: 121, sub_total: 20000, imp: 0, ret: 0, total: 20000, islero: 'ANA PÉREZ'
    });
    expect(receipt.prod).toEqual([{ n: 'DIESEL', p: 10000, c: 2, v: 20000 }]);
    expect(receipt.data.general).toEqual({ numero: '', fecha: '2026-11-5', hora: '09:07' });
    expect(receipt.data.cli).toEqual({ n: 'TRANSPORTES DEL SUR', d: '900123456' });
    expect(receipt.data.veh).toEqual({ p: 'ABC123', k: 1500 });
    expect(receipt.data.res).toEqual({ numero: '18764000001', pre: 'POS', rango: '1 a la 5000', fecha: '2026-1-1' });
  });

  it('sin número de factura, un POS o una factura electrónica sale como comprobante provisional', () => {
    const pos = buildReceipt({ sale: fuelSale(), details: { client, saleType: 'pos', km: '' }, islero: 'Ana' });
    const fe = buildReceipt({ sale: fuelSale(), details: { client, saleType: 'fe', km: '' }, islero: 'Ana' });

    expect(pos.provisional).toBe(true);
    expect(fe.provisional).toBe(true);
  });

  it('con el número que asignó el servidor ya no es provisional y lleva el QR de la página de la factura en FullSuit (solo el original)', () => {
    const invoice = { number: '1234', pdfUrl: 'https://f.co/1234.pdf', qrId: 'a1b2-c3' };
    const original = buildReceipt({ sale: fuelSale(), details: { client, saleType: 'fe', km: '' }, islero: 'Ana', profile, invoice });
    const copy = buildReceipt({ sale: fuelSale(), details: { client, saleType: 'fe', km: '' }, islero: 'Ana', profile, invoice, copy: true });

    expect(original).toMatchObject({ provisional: false, copia: 0, url: 'https://www.fullsuit.co/app-test/#/f/a1b2-c3' });
    expect(original.data.general.numero).toBe('1234');
    expect(original.data.res?.pre).toBe('FE');
    expect(copy.copia).toBe(1);
    expect(copy.url).toBeUndefined();
  });

  it('sin el identificador público de la venta no lleva QR (nunca el PDF)', () => {
    const receipt = buildReceipt({
      sale: fuelSale(), details: { client, saleType: 'fe', km: '' }, islero: 'Ana', profile, invoice: { number: '1234', pdfUrl: 'https://f.co/1234.pdf' }
    });

    expect(receipt.url).toBeUndefined();
  });

  it('el cupo y el cupo libre no son provisionales ni llevan resolución', () => {
    const cupo = buildReceipt({ sale: fuelSale(), details: { client, saleType: 'cupo', km: '' }, islero: 'Ana', profile });
    const libre = buildReceipt({ sale: fuelSale(), details: { client, saleType: 'cupo_libre', km: '' }, islero: 'Ana', profile });

    expect(cupo).toMatchObject({ tipo: 3, provisional: false });
    expect(libre).toMatchObject({ tipo: 4, provisional: false });
    expect(cupo.data.res).toBeUndefined();
  });

  it('el consumidor final se imprime con su dígito de verificación y sin cupo', () => {
    const receipt = buildReceipt({ sale: fuelSale(), details: { client: consumer, saleType: 'pos', km: '' }, islero: 'Ana', credit: 5000 });

    expect(receipt.data.cli.d).toBe(FINAL_CONSUMER_DOCUMENT);
    expect(receipt.data.cli.c).toBeUndefined();
  });

  it('un cliente registrado lleva su cupo si se conoce, y los puntos si se entregan', () => {
    const receipt = buildReceipt({
      sale: fuelSale(), details: { client, saleType: 'cupo', km: '' }, islero: 'Ana', credit: 80000, points: { sale: 20, accumulated: 340 }
    });

    expect(receipt.data.cli.c).toBe(80000);
    expect(receipt.pun).toEqual({ ven: 20, acu: 340 });
  });

  it('quita las comas de los textos: el SDK del datáfono parte cada línea por comas', () => {
    const receipt = buildReceipt({
      sale: fuelSale({ product: 'DIESEL, B10' }), details: { client: { ...client, name: 'PÉREZ, JUAN' }, saleType: 'pos', km: '' }, islero: 'Ana, M.', profile
    });

    expect(receipt.data.o.na).toBe('Estación Norte S.A.S.');
    expect(receipt.data.o.d).toBe('Calle 1 # 2-3');
    expect(receipt.data.cli.n).toBe('PÉREZ JUAN');
    expect(receipt.prod[0].n).toBe('DIESEL B10');
    expect(receipt.islero).toBe('ANA M.');
    expect(cleanReceiptText(' a,  b ,c ')).toBe('a b c');
  });

  it('una venta de canastilla lista sus artículos', () => {
    const basket = fuelSale({
      type: 'basket', product: 'Canastilla', total: 7000, hose: undefined, price: undefined, volume: undefined,
      items: [{ id: 'a', name: 'Agua', qty: 2, price: 2000 }, { id: 'b', name: 'Papas', qty: 1, price: 3000 }]
    });

    const receipt = buildReceipt({ sale: basket, details: { client: consumer, saleType: 'pos', km: '' }, islero: 'Ana' });

    expect(receipt.prod).toEqual([
      { n: 'Agua', p: 2000, c: 2, v: 4000 },
      { n: 'Papas', p: 3000, c: 1, v: 3000 }
    ]);
    expect(receipt.total).toBe(7000);
    expect(receipt.posicion).toBe(0);
    // artículos sin impuesto guardado (ventas anteriores): el subtotal es el total
    expect(receipt.sub_total).toBe(7000);
    expect(receipt.imp).toBe(0);
  });

  it('una venta de canastilla lleva el impuesto de sus artículos, como la app original', () => {
    // Agua: 2 × 2.000 al 19 % = 760 de impuesto; Papas: 1 × 3.000 sin impuesto
    const basket = fuelSale({
      type: 'basket', product: 'Canastilla', total: 7760, hose: undefined, price: undefined, volume: undefined,
      items: [{ id: 'a', name: 'Agua', qty: 2, price: 2000, tax: 0.19 }, { id: 'b', name: 'Papas', qty: 1, price: 3000, tax: 0 }]
    });

    const receipt = buildReceipt({ sale: basket, details: { client: consumer, saleType: 'pos', km: '' }, islero: 'Ana' });

    expect(saleTaxOf(basket)).toBe(760);
    expect(receipt.prod).toEqual([
      { n: 'Agua', p: 2000, c: 2, v: 4000 },
      { n: 'Papas', p: 3000, c: 1, v: 3000 }
    ]);
    expect(receipt.sub_total).toBe(7000);
    expect(receipt.imp).toBe(760);
    expect(receipt.total).toBe(7760);
  });

  it('el combustible no lleva impuesto', () => {
    const receipt = buildReceipt({ sale: fuelSale(), details: { client: consumer, saleType: 'pos', km: '' }, islero: 'Ana' });

    expect(saleTaxOf(fuelSale())).toBe(0);
    expect(receipt.imp).toBe(0);
    expect(receipt.sub_total).toBe(receipt.total);
  });

  it('sin datos de la estación el recibo sale con lo que tenga la venta, sin encabezado vacío', () => {
    const receipt = buildReceipt({ sale: fuelSale(), details: { client, saleType: 'pos', km: '' }, islero: 'Ana' });

    expect(receipt.data.o).toEqual({ ti: 'ESTACION DE SERVICIO', na: '' });
    expect(receipt.data.res).toBeUndefined();
  });

  it('el kilometraje que no es un número se deja en cero', () => {
    const receipt = buildReceipt({ sale: fuelSale(), details: { client, saleType: 'pos', km: 'abc' }, islero: 'Ana' });

    expect(receipt.data.veh?.k).toBe(0);
  });

  it('una venta ya terminada usa la hora en que se cerró', () => {
    const done = new Date(2026, 10, 5, 18, 30).getTime();

    const receipt = buildReceipt({ sale: fuelSale({ doneAt: done }), details: { client, saleType: 'pos', km: '' }, islero: 'Ana' });

    expect(receipt.data.general.hora).toBe('18:30');
  });

  it('una factura a crédito (vale) se marca en el recibo', () => {
    const receipt = buildReceipt({ sale: fuelSale(), details: { client, saleType: 'fe', km: '' }, islero: 'Ana', isVale: true });

    expect(receipt.is_vale).toBe(1);
  });

  it('la resolución sale como en FullEDS: rango "X a la Y" y fecha de inicio sin ceros', () => {
    const receipt = buildReceipt({ sale: fuelSale(), details: { client, saleType: 'fe', km: '' }, islero: 'Ana', profile });

    expect(receipt.data.res).toEqual({ numero: '18764000002', pre: 'FE', rango: '1 a la 900', fecha: '2026-2-1' });
  });

  it('la resolución con que el servidor numeró la factura manda sobre la guardada en el equipo', () => {
    const invoice = {
      number: '77', resolution: { number: '18764999999', prefix: 'POSN', rangeInitial: 100, rangeFinal: 200, validFrom: '2026-10-15' }
    };

    const receipt = buildReceipt({ sale: fuelSale(), details: { client, saleType: 'pos', km: '' }, islero: 'Ana', profile, invoice });

    expect(receipt.data.res).toEqual({ numero: '18764999999', pre: 'POSN', rango: '100 a la 200', fecha: '2026-10-15' });
  });

  it('el prefijo no sale dos veces: el número ya lo trae y el recibo pone el de la resolución', () => {
    const invoice = {
      number: 'P1FE50', resolution: { number: '18764088871826', prefix: 'P1FE', rangeInitial: 1, rangeFinal: 1000, validFrom: '2025-02-14' }
    };

    const receipt = buildReceipt({ sale: fuelSale(), details: { client, saleType: 'fe', km: '' }, islero: 'Ana', profile, invoice });

    expect(receipt.data.general.numero).toBe('50');
    expect(receipt.data.res?.pre).toBe('P1FE');
    expect(receiptLines(receipt).map(line => line.text)).toContain('P1FE50');
    expect(receiptLines(receipt).map(line => line.text)).not.toContain('P1FEP1FE50');
  });

  it('los puntos que devolvió el servidor con la factura van en el recibo', () => {
    const invoice = { number: '77', points: { sale: 12, accumulated: 512 } };

    const receipt = buildReceipt({ sale: fuelSale(), details: { client, saleType: 'fe', km: '' }, islero: 'Ana', invoice });

    expect(receipt.pun).toEqual({ ven: 12, acu: 512 });
  });

  describe('bono de fidelización', () => {
    it('la venta de combustible lleva el bono de la regla de mayor monto que alcanza', () => {
      const small = buildReceipt({ sale: fuelSale({ total: 20000 }), details: { client, saleType: 'pos', km: '' }, islero: 'Ana', profile: { ...profile, bonus: bonus() } });
      const big = buildReceipt({ sale: fuelSale({ total: 50000 }), details: { client, saleType: 'pos', km: '' }, islero: 'Ana', profile: { ...profile, bonus: bonus() } });

      expect(small).toMatchObject({ efp: 1, efpTitle: 'BONO LAVADO', efpCopies: 1 });
      expect(big).toMatchObject({ efp: 1, efpTitle: 'BONO CAFE', efpCopies: 2 });
    });

    it('sin regla alcanzada, con el bono apagado o sin configuración, no hay bono', () => {
      expect(bonusFor(fuelSale({ total: 9999 }), bonus())).toBeUndefined();
      expect(bonusFor(fuelSale({ total: 90000 }), bonus({ fuel: { enabled: false, rules: bonus().fuel.rules } }))).toBeUndefined();
      expect(bonusFor(fuelSale(), undefined)).toBeUndefined();
      expect(buildReceipt({ sale: fuelSale(), details: { client, saleType: 'pos', km: '' }, islero: 'Ana', profile }).efp).toBeUndefined();
    });

    it('la copia nunca lleva el bono', () => {
      const copy = buildReceipt({
        sale: fuelSale(), details: { client, saleType: 'pos', km: '' }, islero: 'Ana', profile: { ...profile, bonus: bonus() }, copy: true
      });

      expect(copy.efp).toBeUndefined();
    });

    it('la canastilla lleva un bono cuando supera el valor configurado', () => {
      const basket = (total: number) => fuelSale({ type: 'basket', total, items: [] });
      const config = bonus({ basket: { enabled: true, value: 30000 } });

      expect(bonusFor(basket(30000), config)).toBeUndefined();
      expect(bonusFor(basket(30001), config)).toEqual({ title: '', copies: 1 });
      expect(bonusFor(basket(90000), bonus())).toBeUndefined();
    });
  });
});

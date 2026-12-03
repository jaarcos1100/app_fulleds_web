import { allowedSaleTypes, isFinalConsumer } from './sale-types';

describe('allowedSaleTypes', () => {
  it('al consumidor final solo se le vende en POS o factura electrónica', () => {
    expect(allowedSaleTypes({ nit: '222222222222' })).toEqual(['pos', 'fe']);
  });

  it('un cliente con cupo puede comprar de cualquier tipo', () => {
    expect(allowedSaleTypes({ nit: '900123456' })).toEqual(['pos', 'fe', 'cupo', 'cupo_libre']);
  });

  it('sin cliente elegido se ofrecen todos', () => {
    expect(allowedSaleTypes(undefined)).toEqual(['pos', 'fe', 'cupo', 'cupo_libre']);
  });
});

describe('allowedSaleTypes con restricción', () => {
  const base = { typeSold: 'none', isVale: false, isCupo: false, requirePrint: false } as const;

  it('sin restricción (none) se ofrecen todos', () => {
    expect(allowedSaleTypes({ nit: '900' }, base)).toEqual(['pos', 'fe', 'cupo', 'cupo_libre']);
  });

  it('fe obliga a factura electrónica', () => {
    expect(allowedSaleTypes({ nit: '900' }, { ...base, typeSold: 'fe' })).toEqual(['fe']);
  });

  it('cupo obliga a cupo, o a cupo libre con is_cupo', () => {
    expect(allowedSaleTypes({ nit: '900' }, { ...base, typeSold: 'cupo' })).toEqual(['cupo']);
    expect(allowedSaleTypes({ nit: '900' }, { ...base, typeSold: 'cupo', isCupo: true })).toEqual(['cupo_libre']);
  });

  it('al consumidor final no le aplica ninguna restricción', () => {
    expect(allowedSaleTypes({ nit: '222222222222' }, { ...base, typeSold: 'cupo' })).toEqual(['pos', 'fe']);
  });
});

describe('isFinalConsumer', () => {
  it.each([
    ['222222222222', true],
    [' 222222222222 ', true],
    ['2222222222', false],
    ['900123456', false],
    ['', false]
  ])('el documento "%s" → %s', (nit, expected) => {
    expect(isFinalConsumer({ nit })).toBe(expected);
  });

  it('el consumidor final del servidor (con id) también lo es: se reconoce por el documento', () => {
    expect(isFinalConsumer({ id: 'srv-1', nit: '222222222222', name: 'CONSUMIDOR FINAL' } as never)).toBe(true);
  });
});

import { Sale } from '../models';
import { basketSaleBody, isleSaleBody, isQuotaType, saleBody, usesLocalClient } from './sale-payload';

const sale = (changes: Partial<Sale> = {}): Sale => ({
  id: 'sale-1', type: 'fuel', product: 'DIESEL', plaque: 'abc123', total: 50000, status: 'done', synced: false, at: 1, island: 1,
  volume: 4.237, mode: '1', isleKey: 'isle-1', pumpKey: 'pump-1', hoseKey: 'hose-1', saleType: 'cupo', paymentCode: 10, km: '',
  client: { id: 'client-1', nit: '900123456', name: 'TRANSPORTES' },
  ...changes
});

describe('isleSaleBody', () => {
  it('envía siempre el cliente y la placa (en mayúsculas), junto a la isla, el surtidor y la manguera', () => {
    expect(isleSaleBody(sale())).toEqual({
      client_sale_id: 'sale-1', type_sale: 'CUPO', isle: 'isle-1', pump: 'pump-1', hose: 'hose-1', type_pay: 'EFECTIVO',
      plaque: 'ABC123', client: 'client-1', total_value: 50000
    });
  });

  it('lleva el turno de la venta (shift_client_id) en combustible y en canastilla; sin turno no lo envía', () => {
    expect(isleSaleBody(sale({ shiftId: 'shift-1' }))?.shift_client_id).toBe('shift-1');
    expect(isleSaleBody(sale())).not.toHaveProperty('shift_client_id');
    expect(basketSaleBody(sale({ type: 'basket', shiftId: 'shift-1', items: [{ id: 'a'.repeat(24), name: 'Agua', qty: 1, price: 2000 }] }))?.shift_client_id)
      .toBe('shift-1');
  });

  it.each([
    ['pos', 'POS'], ['fe', 'ELECTRONICA'], ['cupo', 'CUPO'], ['cupo_libre', 'CUPO_LIBRE']
  ] as const)('el tipo de venta %s es %s en el servidor', (saleType, expected) => {
    expect(isleSaleBody(sale({ saleType }))?.type_sale).toBe(expected);
  });

  it('cupo y cupo libre se reconocen como ventas a cupo; POS y factura electrónica no', () => {
    expect(isQuotaType('cupo')).toBe(true);
    expect(isQuotaType('cupo_libre')).toBe(true);
    expect(isQuotaType('pos')).toBe(false);
    expect(isQuotaType('fe')).toBe(false);
    expect(isQuotaType(undefined)).toBe(false);
  });

  it.each([
    [10, 'EFECTIVO'], [48, 'TARJETA_CREDITO'], [49, 'TARJETA_DEBITO'], [30, 'TRANSFERENCIA'], [20, 'CHEQUE']
  ])('el medio de pago %i es %s en el servidor', (paymentCode, expected) => {
    expect(isleSaleBody(sale({ paymentCode }))?.type_pay).toBe(expected);
  });

  it('por dinero envía el valor exacto y por volumen, el volumen (nunca los dos)', () => {
    const money = isleSaleBody(sale({ mode: '1' }))!;
    expect(money.total_value).toBe(50000);
    expect(money.volume).toBeUndefined();

    const volume = isleSaleBody(sale({ mode: '2' }))!;
    expect(volume.volume).toBe(4.237);
    expect(volume.total_value).toBeUndefined();
  });

  it('una venta guardada antes con modo Full (sin valor escrito) se envía por volumen', () => {
    const body = isleSaleBody(sale({ mode: '0' }))!;
    expect(body.volume).toBe(4.237);
    expect(body.total_value).toBeUndefined();
  });

  it('en POS con el consumidor final (sin id) no envía cliente: el servidor usa el cliente varios, pero sí la placa', () => {
    const body = isleSaleBody(sale({ saleType: 'pos', client: { nit: '222222222222', name: 'CONSUMIDOR FINAL' } }))!;
    expect(body.client).toBeUndefined();
    expect(body.plaque).toBe('ABC123');
  });

  it('envía el kilometraje solo si se escribió', () => {
    expect(isleSaleBody(sale({ km: ' 1500 ' }))?.mileage).toBe('1500');
    expect(isleSaleBody(sale({ km: '  ' }))?.mileage).toBeUndefined();
  });

  it('un cliente creado en el equipo no se envía: la venta espera a que se suba', () => {
    const local = sale({ client: { id: 'local-9', nit: '1', name: 'Ana', pending: true } });
    expect(usesLocalClient(local)).toBe(true);
    expect(isleSaleBody(local)?.client).toBeUndefined();
    expect(usesLocalClient(sale())).toBe(false);
  });

  it.each([
    ['sin id de la isla', { isleKey: undefined }],
    ['sin id del surtidor', { pumpKey: undefined }],
    ['sin id de la manguera', { hoseKey: undefined }],
    ['sin tipo de venta', { saleType: undefined }],
    ['con un medio de pago desconocido', { paymentCode: 99 }],
    ['sin medio de pago', { paymentCode: undefined }],
    ['sin placa', { plaque: '' }],
    ['de canastilla', { type: 'basket' as const }]
  ])('una venta %s no se puede enviar', (_name, changes) => {
    expect(isleSaleBody(sale(changes))).toBeNull();
  });
});

const ITEM_1 = '64b7f0a2c3d4e5f607182931';
const ITEM_2 = '64b7f0a2c3d4e5f607182932';

const basketSale = (changes: Partial<Sale> = {}): Sale => ({
  id: 'sale-2', type: 'basket', product: 'CANASTILLA', plaque: 'abc123', total: 7000, status: 'done', synced: false, at: 1, island: 1,
  isleKey: 'isle-1', saleType: 'pos', paymentCode: 10, km: '',
  items: [{ id: ITEM_1, name: 'Agua', qty: 2, price: 2500 }, { id: ITEM_2, name: 'Café', qty: 1, price: 2000 }],
  client: { id: 'client-1', nit: '900123456', name: 'TRANSPORTES' },
  ...changes
});

describe('basketSaleBody', () => {
  it('envía los artículos con su cantidad (sin valores), la isla, el cliente, la placa y el pago', () => {
    expect(basketSaleBody(basketSale())).toEqual({
      client_sale_id: 'sale-2', type_sale: 'POS', isle: 'isle-1', type_pay: 'EFECTIVO', plaque: 'ABC123', client: 'client-1',
      items: [{ item: ITEM_1, quantity: 2 }, { item: ITEM_2, quantity: 1 }]
    });
  });

  it('no envía el kilometraje si no se escribió, y si se escribió lo envía sin espacios', () => {
    expect(basketSaleBody(basketSale())?.mileage).toBeUndefined();
    expect(basketSaleBody(basketSale({ km: ' 1500 ' }))?.mileage).toBe('1500');
  });

  it('un cliente creado en el equipo no se envía: la venta espera a que se suba', () => {
    expect(basketSaleBody(basketSale({ client: { id: 'local-1', nit: '123', name: 'ANA', pending: true } }))?.client).toBeUndefined();
  });

  it.each([
    ['sin id de la isla', { isleKey: undefined }],
    ['sin tipo de venta', { saleType: undefined }],
    ['con un medio de pago desconocido', { paymentCode: 99 }],
    ['sin placa', { plaque: '' }],
    ['sin productos', { items: [] }],
    ['con productos de ejemplo (sin id del servidor)', { items: [{ id: '1', name: 'Agua', qty: 1, price: 2500 }] }],
    ['con una cantidad en cero', { items: [{ id: ITEM_1, name: 'Agua', qty: 0, price: 2500 }] }],
    ['de combustible', { type: 'fuel' as const }]
  ])('una venta %s no se puede enviar', (_name, changes) => {
    expect(basketSaleBody(basketSale(changes))).toBeNull();
  });
});

describe('saleBody', () => {
  it('elige el cuerpo según el tipo de venta', () => {
    expect(saleBody(sale())).toHaveProperty('hose', 'hose-1');
    expect(saleBody(basketSale())).toHaveProperty('items');
  });
});

describe('ventas a cupo de canastilla', () => {
  it('el tipo de venta cupo libre también se envía en la canastilla', () => {
    expect(basketSaleBody(basketSale({ saleType: 'cupo_libre' }))?.type_sale).toBe('CUPO_LIBRE');
    expect(basketSaleBody(basketSale({ saleType: 'cupo' }))?.type_sale).toBe('CUPO');
  });
});

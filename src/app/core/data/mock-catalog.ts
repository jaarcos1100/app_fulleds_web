import {
  Client, FuelKey, FuelProduct, Hose, Island, PaymentOption, SaleTypeOption
} from '../models';

/**
 * Datos de ejemplo. Las islas (MOCK_ISLANDS) ya no las usa la app: solo sirven como datos de prueba. El resto
 * se cargará del backend con conexión y se guardará en el dispositivo para trabajar sin conexión.
 */

export const MOCK_FUELS: Record<FuelKey, FuelProduct> = {
  gasolina: { name: 'GASOLINA', color: '#bd27d4', price: 15200, img: 'gasoline.png' },
  diesel: { name: 'DIESEL', color: '#b5d62e', price: 11800, img: 'diesel.png' },
  urea: { name: 'UREA', color: '#2f5bc4', price: 9500, img: 'urea.png' }
};

const hose = (id: number, fuel: FuelKey): Hose => ({ id, product: MOCK_FUELS[fuel].name, fuel, price: MOCK_FUELS[fuel].price });

export const MOCK_ISLANDS: Island[] = [
  {
    id: 1, name: 'Isla 1', info: '4 mangueras · 1 surtidor',
    pumps: [{ id: 100, sides: [[hose(121, 'diesel'), hose(122, 'gasolina')], [hose(124, 'diesel'), hose(123, 'gasolina')]] }]
  },
  {
    id: 2, name: 'Isla 2', info: '4 mangueras · 2 surtidores',
    pumps: [
      { id: 200, sides: [[hose(211, 'gasolina')], [hose(212, 'gasolina')]] },
      { id: 300, sides: [[hose(311, 'diesel')], [hose(312, 'urea')]] }
    ]
  },
  {
    id: 3, name: 'Isla 3', info: '2 mangueras · 1 surtidor',
    pumps: [{ id: 400, sides: [[hose(411, 'diesel')], [hose(412, 'urea')]] }]
  }
];

export const MOCK_CLIENTS: Client[] = [
  { nit: '222222222222', name: 'CONSUMIDOR FINAL' },
  { nit: '900123456', name: 'TRANSPORTES EL RAPIDO SAS' },
  { nit: '800987654', name: 'LOGISTICA DEL CARIBE LTDA' }
];

export const SALE_TYPES: SaleTypeOption[] = [
  { code: 'pos', name: 'POS', icon: 'receipt-outline' },
  { code: 'fe', name: 'FACTURA ELECTRÓNICA', icon: 'cloud-upload' },
  { code: 'cupo', name: 'CUPO', icon: 'cube' },
  { code: 'cupo_libre', name: 'CUPO LIBRE', icon: 'cube-outline' }
];

export const PAYMENT_OPTIONS: PaymentOption[] = [
  { code: 10, name: 'Efectivo', icon: 'cash-outline' },
  { code: 48, name: 'Tarjeta Crédito', icon: 'card-outline' },
  { code: 49, name: 'Tarjeta Débito', icon: 'card-outline' },
  { code: 30, name: 'Transferencia credito', icon: 'phone-portrait-outline' },
  { code: 20, name: 'Cheque', icon: 'newspaper-outline' }
];

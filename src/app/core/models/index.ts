import type { ReceiptResolution } from './receipt';

export type FuelKey = 'gasolina' | 'diesel' | 'urea';

export interface FuelProduct {
  name: string;
  color: string;
  price: number;
  img: string;
}

export interface Hose {
  id: number;
  /** `_id` de la manguera en el backend: las ventas de estación identifican así la manguera. */
  key?: string;
  /** Nombre del producto (artículo) que vende la manguera, tal como está en el backend. */
  product: string;
  /** Tipo de combustible: define el color y el ícono. */
  fuel: FuelKey;
  /** Precio por galón (el `unit_value` del artículo). */
  price: number;
}

export interface Pump {
  id: number;
  /** `_id` del surtidor en el backend. */
  key?: string;
  /** Nombre del surtidor; si no tiene, la pantalla muestra "Surtidor {id}". */
  name?: string;
  /** [lado 1, lado 2] */
  sides: Hose[][];
}

/** Quién tiene abierto el turno de una isla (solo se conoce con conexión). */
export interface IslandOccupant {
  user: string;
  /** Fecha del turno tal como la guarda el backend (ver `formatServerTime`). */
  since: string;
}

export interface Island {
  id: number;
  /** `_id` de la isla en el backend: con él se abre el turno y se registran las ventas. */
  key?: string;
  name: string;
  info: string;
  pumps: Pump[];
  /** Hay un turno abierto en la isla. No se guarda en el dispositivo: sin conexión no se puede saber. */
  occupied?: IslandOccupant;
}

/**
 * Turno del islero en una isla. Se abre en el dispositivo (con o sin conexión) y se registra en el backend en cuanto
 * se puede. El `clientId` hace que reintentar la apertura no cree un segundo turno.
 */
export interface Shift {
  clientId: string;
  /** Usuario dueño del turno (correo en minúsculas, como la sesión). */
  email: string;
  organizationId: string;
  islandId: number;
  /** Falta en las islas de ejemplo: ese turno solo existe en el dispositivo. */
  islandKey?: string;
  islandName: string;
  openedAt: number;
  /** `_id` del turno en el backend; falta mientras no se haya podido registrar. */
  serverId?: string;
  /** Cuándo se cerró en el dispositivo. */
  closedAt?: number;
  /** Lectura de los contadores de las mangueras: la inicial al abrir y la final al cerrar. Faltan en turnos antiguos. */
  readings?: HoseReading[];
  /** Por qué el servidor rechazó el cierre en el último intento (el turno sigue pendiente). */
  syncError?: string;
}

/** Lectura del contador de una manguera: los galones acumulados que marca el surtidor. */
export interface HoseReading {
  hoseId: number;
  /** `_id` de la manguera en el backend (falta en las islas de ejemplo). */
  hoseKey?: string;
  /** Lo que marcaba al abrir el turno. */
  initial: number;
  /** Lo que marcaba al cerrarlo. */
  final?: number;
}

/** Lectura de una manguera tal como se envía al servidor. */
export interface HoseVolume {
  hose: string;
  volume: number;
}

/** Islas de una organización tal como se guardaron en el dispositivo la última vez que se descargaron. */
export interface StationSnapshot {
  organizationId: string;
  islands: Island[];
  /** Cuándo se descargaron (milisegundos desde 1970). */
  fetchedAt: number;
}

/** Catálogo de canastilla de una organización tal como se guardó en el dispositivo la última vez que se descargó. */
export interface BasketSnapshot {
  organizationId: string;
  products: BasketProduct[];
  /** Cuándo se descargó (milisegundos desde 1970). */
  fetchedAt: number;
}

export interface BasketProduct {
  /** `_id` del artículo de la canastilla en el backend. */
  id: string;
  name: string;
  /** Valor de venta de una unidad. */
  price: number;
  /** Fracción de impuesto, ej. 0.19 */
  tax: number;
  /** Unidades que hay en la canastilla (no el stock general). Sin dato, no se limita la venta. */
  stock?: number;
  /** `false` cuando el artículo está agotado: se muestra pero no se puede vender. Sin dato, está disponible. */
  available?: boolean;
}

export interface CartLine extends BasketProduct {
  qty: number;
}

export interface Client {
  /**
   * `_id` del cliente en el backend. Un cliente creado en la app sin conexión tiene un id propio del equipo
   * (`pending`) hasta que se sube; después el id del servidor lo reemplaza. Falta en el consumidor final de
   * ejemplo: el backend lo pone solo en las ventas POS.
   */
  id?: string;
  nit: string;
  name: string;
  /** Creado en este equipo y todavía sin subir al servidor. */
  pending?: boolean;
}

/** Tipos de documento que acepta el backend. */
export const TYPE_NITS: { code: string; label: string }[] = [
  { code: 'CEDULA', label: 'Cédula' },
  { code: 'NIT', label: 'NIT' },
  { code: 'CEDULA_EXTRANJERIA', label: 'Cédula de extranjería' },
  { code: 'NIT_EXTRANJERIA', label: 'NIT extranjero' },
  { code: 'REGISTRO_CIVIL', label: 'Registro civil' },
  { code: 'TARJETA_IDENTIDAD', label: 'Tarjeta de identidad' },
  { code: 'PASAPORTE', label: 'Pasaporte' },
  { code: 'NUIP', label: 'NUIP' }
];

/** Datos para crear un cliente nacional (los mismos que valida el backend en `POST /station/clients`). */
export interface ClientDraft {
  names: string;
  last_name?: string;
  email: string;
  type_nit: string;
  nit: string;
  phone: string;
  digitVerification: number;
  /** `_id` del municipio. */
  location: string;
  address: string;
}

/** Cliente creado en el equipo que espera subirse. `error` es el motivo del último intento rechazado por el servidor. */
export interface PendingClient {
  localId: string;
  draft: ClientDraft;
  error?: string;
}

export interface Municipality {
  id: string;
  name: string;
  /** Código DIAN del municipio (no viene en descargas antiguas). */
  code?: string;
}

export interface Department {
  code: string;
  name: string;
  municipalities: Municipality[];
}

/** Departamentos con sus municipios, para elegir la ubicación de un cliente nuevo sin conexión. */
export interface LocationCatalog {
  departments: Department[];
  fetchedAt: number;
}

/** `cupo` descuenta del cupo del cliente; `cupo_libre` no valida ni descuenta nada (como en FullEDS). */
export type SaleTypeCode = 'pos' | 'fe' | 'cupo' | 'cupo_libre';

export interface SaleTypeOption {
  code: SaleTypeCode;
  name: string;
  icon: string;
}

export interface PaymentOption {
  code: number;
  name: string;
  icon: string;
}

/** Datos del usuario que devuelve el backend al iniciar sesión (se guardan para poder entrar sin conexión). */
export interface UserProfile {
  name: string;
  userId?: string;
  organizationId?: string;
  organizationName?: string;
}

/** Lo que se guarda por usuario para poder entrar sin conexión: nunca la contraseña, solo su hash con sal. */
export interface CachedCredential {
  salt: string;
  hash: string;
  profile: UserProfile;
  token: string;
  refreshToken?: string;
}

export interface Session extends UserProfile {
  email: string;
  token: string;
  refreshToken?: string;
}

/** 1 = Dinero, 2 = Volumen. ('0' = Full existió en versiones que simulaban el surtidor.) */
export type AuthorizeMode = '0' | '1' | '2';

export type SaleKind = 'fuel' | 'basket';

export interface SaleItem {
  id: string;
  name: string;
  qty: number;
  /** Valor de una unidad sin impuesto. */
  price: number;
  /** Fracción de impuesto del artículo, ej. 0.19 (las ventas guardadas antes de tenerla no llevan impuesto). */
  tax?: number;
}

export interface Sale {
  /** Generado en el cliente: permite sincronizar sin duplicar (idempotencia). */
  id: string;
  type: SaleKind;
  product: string;
  plaque: string;
  total: number;
  /** open = pendiente por facturar, done = facturada */
  status: 'open' | 'done';
  synced: boolean;
  at: number;
  island: number;

  // combustible
  hose?: number;
  price?: number;
  volume?: number;
  /** Qué escribió el islero (dinero o volumen): define si al servidor se le envía el valor o el volumen. */
  mode?: AuthorizeMode;
  /** `_id` de la isla, el surtidor y la manguera en el backend: las ventas de estación se identifican con ellos. */
  isleKey?: string;
  pumpKey?: string;
  hoseKey?: string;
  /** Turno (su `clientId`) en el que se hizo la venta: se envía antes de cerrarlo. */
  shiftId?: string;
  /** Por qué el servidor rechazó la venta en el último intento (sigue pendiente). */
  syncError?: string;
  /** Factura que el servidor asignó al recibir la venta. */
  invoice?: Invoice;

  // canastilla
  items?: SaleItem[];

  // se completan al facturar
  client?: Client;
  saleType?: SaleTypeCode;
  payment?: string;
  paymentCode?: number;
  km?: string;
  copies?: number;
  printed?: boolean;
  doneAt?: number;
}

/** Factura de una venta ya recibida por el servidor (electrónica aceptada por la DIAN, o POS). */
export interface Invoice {
  number: string;
  pdfUrl?: string;
  xmlUrl?: string;
  /** Identificador público de la venta (`idUuidQr`): con él la página de FullSuit muestra la factura. Va en el QR del recibo. */
  qrId?: string;
  /** Resolución con que el servidor numeró la factura (va en el recibo en vez de la guardada en el equipo). */
  resolution?: ReceiptResolution;
  /** Puntos que ganó la venta y saldo de la placa después de ella (solo si ganó puntos). */
  points?: { sale: number; accumulated: number };
}

export interface InvoiceDetails {
  client: Client;
  saleType: SaleTypeCode;
  payment: string;
  paymentCode: number;
  km: string;
  copies: number;
}

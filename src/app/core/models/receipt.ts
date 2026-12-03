/**
 * Recibo de una venta, en el formato compacto que imprime el plugin del datáfono de Credibanco (el mismo `recipe` que arma
 * FullEDS local). Los nombres cortos son los del plugin: no cambiarlos.
 */

/** 1 = POS, 2 = factura electrónica, 3 = cupo, 4 = cupo libre. */
export type ReceiptKind = 1 | 2 | 3 | 4;

export interface Receipt {
  entity: 'recibo';
  method: 'CREATE';
  tipo: ReceiptKind;
  /** 0 = original, 1 = copia sin validez para el administrador. */
  copia: 0 | 1;
  /** 1 = la factura es a crédito (vale). */
  is_vale: 0 | 1;
  /**
   * Comprobante sin número oficial: la venta (POS o factura electrónica) se hizo sin conexión y el servidor asigna el
   * número al recibirla. No lo usa el plugin: lo usa quien dibuja el recibo para avisarlo.
   */
  provisional: boolean;
  /** Dirección que lleva el QR de la factura (solo en el original). */
  url?: string;
  data: {
    /** Encabezado de la estación. */
    o: ReceiptHeader;
    /** Resolución de facturación (solo POS y factura electrónica). */
    res?: { numero: string; pre: string; rango: string; fecha: string };
    general: { numero: string; fecha: string; hora: string };
    cli: { n: string; d: string; /** cupo disponible */ c?: number };
    veh?: { p: string; k: number };
  };
  isla: number;
  posicion: number;
  prod: { n: string; p: number; c: number; v: number }[];
  sub_total: number;
  imp: number;
  ret: number;
  total: number;
  /** Puntos de la venta y acumulados de la placa. */
  pun?: { ven: number; acu: number };
  islero: string;
  /** 1 = imprimir el ticket (bono) de fidelización al final del original (la copia nunca lo lleva). */
  efp?: 0 | 1;
  /** Título del bono; el plugin pone "PLAN FIDELIZACION-BONO" si va vacío. */
  efpTitle?: string;
  /** Cuántos bonos imprimir. */
  efpCopies?: number;
}

export interface ReceiptHeader {
  /** Título: "ESTACION DE SERVICIO". */
  ti: string;
  /** Nombre de la estación. */
  na: string;
  /** NIT con dígito de verificación. */
  ni?: string;
  /** Municipio y departamento. */
  m?: string;
  d?: string;
  te?: string;
  e?: string;
}

/** Resolución de facturación habilitada (`resolution` de la venta y de `GET /station/print-profile`). */
export interface ReceiptResolution {
  number: string;
  prefix: string;
  rangeInitial: number;
  rangeFinal: number;
  /** Fecha desde la que rige (AAAA-MM-DD). */
  validFrom: string;
  /** Fecha hasta la que rige (AAAA-MM-DD). No va en el recibo. */
  validUntil?: string;
}

/** Regla del bono de combustible: la venta que alcanza `amount` imprime `copies` bonos con ese título. */
export interface BonusRule {
  title: string;
  amount: number;
  copies: number;
}

/** Configuración del ticket (bono) de fidelización de la estación, como la usa el backend al registrar la venta. */
export interface BonusConfig {
  fuel: { enabled: boolean; rules: BonusRule[] };
  /** La venta de canastilla que supera (estrictamente) `value` imprime un bono. */
  basket: { enabled: boolean; value: number };
}

/**
 * Datos fijos que necesita el recibo y que la app no tiene: los entrega el backend (`GET /station/print-profile`) y se
 * guardan en el equipo para poder imprimir sin conexión.
 */
export interface PrintProfile {
  station: {
    name: string;
    nit?: string;
    location?: string;
    address?: string;
    phone?: string;
    email?: string;
  };
  resolutions?: { pos?: ReceiptResolution; fe?: ReceiptResolution };
  bonus?: BonusConfig;
}

/** Una línea del recibo ya con su formato, para dibujarla en pantalla o mandarla a la impresora. */
export interface ReceiptLine {
  text: string;
  align: 'left' | 'center';
  big?: boolean;
  /** En vez del texto va un código QR con esta dirección (la impresora Bluetooth lo dibuja; en pantalla se ve el texto). */
  qr?: string;
}

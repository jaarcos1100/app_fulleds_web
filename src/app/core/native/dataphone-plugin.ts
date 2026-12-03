import { InjectionToken } from '@angular/core';
import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * Plugin nativo del datáfono y la impresora de Credibanco (`plugins/dataphone`, solo Android). Habla con el SDK de
 * Credibanco, que a su vez abre las apps del SmartPOS: en un celular o un emulador cualquiera no existe.
 */
export interface DataphonePlugin {
  echo(options: { value: string }): Promise<{ value: string }>;
  /** Cobra con tarjeta. Los valores van como texto, en pesos enteros. Resuelve cuando el cobro termina (aprobado o no). */
  startSell(options: { amount: string; tax: string; tip: string; iac: string }): Promise<{ resultCode?: number; extras?: Record<string, string> }>;
  /** Cobra con el QR tradicional de Credibanco (no Bre-B). Mismos parámetros que `startSell`; 8000 = aprobado. */
  startSellQR(options: { amount: string; tax: string; tip: string; iac: string }): Promise<{ resultCode?: number; extras?: Record<string, string> }>;
  /**
   * Cobra con el QR Bre-B (`startSellBreB` del SDK 2.4.0.0 → `ExternalSellBreBActivity` de la app de Credibanco 3.13+).
   * Mismos parámetros; 8000 = aprobado, 8010 = rechazado, 8020 = error.
   */
  startSellBreB(options: { amount: string; tax: string; tip: string; iac: string }): Promise<{ resultCode?: number; extras?: Record<string, string> }>;
  /**
   * Imprime el recibo de una venta. `json` es el `Receipt` serializado. `qrWithoutPermission`: el recibo salió sin QR porque
   * la app de impresión de Credibanco no tiene permiso de almacenamiento (sin él se cerraría sin imprimir nada).
   */
  print(options: { json: string }): Promise<{ qrWithoutPermission?: boolean } | void>;
  /** Imprime el ticket de cierre de turno. `json` es `{ body: { shift, data } }`. */
  printShiftClosureTicket(options: { json: string }): Promise<void>;
}

/** El plugin, registrado por su nombre nativo. En el navegador sus métodos fallan: se usa solo en Android. */
export const Dataphone = registerPlugin<DataphonePlugin>('dataphone');

/**
 * Se entrega envuelto en un objeto simple: el proxy de Capacitor responde a cualquier propiedad (incluida `then`), así que
 * si algo lo trata como una promesa llama a un método que en el navegador no existe y deja un rechazo sin atender.
 */
export const DATAPHONE = new InjectionToken<DataphonePlugin>('dataphone', {
  providedIn: 'root',
  factory: () => ({
    echo: (options) => Dataphone.echo(options),
    startSell: (options) => Dataphone.startSell(options),
    startSellQR: (options) => Dataphone.startSellQR(options),
    startSellBreB: (options) => Dataphone.startSellBreB(options),
    print: (options) => Dataphone.print(options),
    printShiftClosureTicket: (options) => Dataphone.printShiftClosureTicket(options)
  })
});

/** La app corre en Android (donde existe el plugin). */
export const IS_ANDROID = new InjectionToken<boolean>('isAndroid', {
  providedIn: 'root',
  factory: () => Capacitor.getPlatform() === 'android'
});

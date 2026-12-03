import { Injectable, computed, inject } from '@angular/core';
import { DATAPHONE, IS_ANDROID } from '../native/dataphone-plugin';
import { Receipt } from '../models/receipt';
import { DeviceSettingsService } from './device-settings.service';

/** Código con el que el SDK de Credibanco avisa que el cobro se aprobó (el mismo que usa la app original). */
export const SELL_APPROVED_CODE = 6000;

/**
 * Código de cobro QR aprobado según el demo del SDK 2.4.0.0 (8010 rechazado, 8020 error). En el N86 un Bre-B aprobado llegó
 * con 6000 + RESPONSE_CODE "00": ver `isApproved`.
 */
export const QR_SELL_APPROVED_CODE = 8000;

/** Cómo se cobra en el datáfono: con tarjeta o por QR (Bre-B). */
export type ChargeMethod = 'card' | 'qr';

/** Qué pasó al mandar el recibo a la impresora de Credibanco. */
export interface DataphonePrintResult {
  ok: boolean;
  /** Se imprimió, pero con una limitación que el islero puede arreglar. */
  warning?: string;
}

/**
 * La app de impresión de Credibanco lee el QR de un archivo con su propio permiso de almacenamiento; sin él el recibo sale
 * sin QR (ver `printAppCanReadQr` en el plugin).
 */
export const QR_PERMISSION_WARNING =
  'Recibo impreso sin QR: activa el permiso de Almacenamiento de la app de impresión de Credibanco ' +
  '(Ajustes → Aplicaciones → SmartPOS Periféricos → Permisos).';

export interface ChargeResult {
  approved: boolean;
  /** Código que devolvió el datáfono, si respondió. */
  code?: number;
  /** Qué pasó cuando no se aprobó o no se pudo cobrar. */
  message?: string;
}

/**
 * Conexión con el datáfono y la impresora de Credibanco por medio del plugin nativo. Solo actúa en Android y con la opción
 * activada en la configuración del equipo (datáfono / impresora). Nunca lanza: devuelve el resultado.
 */
@Injectable({ providedIn: 'root' })
export class DataphoneService {
  private plugin = inject(DATAPHONE);
  private android = inject(IS_ANDROID);
  private settings = inject(DeviceSettingsService);

  /** El equipo es un datáfono de Credibanco y se puede cobrar con tarjeta. */
  readonly canCharge = computed(() => this.android && this.settings.dataphone());

  /** El equipo tiene la impresora integrada de Credibanco y se puede imprimir. */
  readonly canPrint = computed(() => this.android && this.settings.printer());

  /** Cobra `amount` pesos (con `tax` de impuesto incluido) con tarjeta o, con `method` 'qr', por QR / Bre-B. */
  async charge(amount: number, tax = 0, method: ChargeMethod = 'card'): Promise<ChargeResult> {
    if (!this.canCharge()) {
      return { approved: false, message: 'Este equipo no tiene datáfono configurado.' };
    }
    const value = Math.round(amount);
    if (!Number.isFinite(value) || value < 1) {
      return { approved: false, message: 'El valor a cobrar debe ser de al menos $1.' };
    }
    try {
      const options = { amount: String(value), tax: String(Math.max(0, Math.round(tax))), tip: '0', iac: '0' };
      const qr = method === 'qr';
      // 'qr' es Bre-B: la pantalla nueva de Credibanco, no el QR tradicional (`startSellQR`)
      const result = await (qr ? this.plugin.startSellBreB(options) : this.plugin.startSell(options));
      const code = typeof result?.resultCode === 'number' ? result.resultCode : undefined;
      const responseCode = result?.extras?.['RESPONSE_CODE'];
      if (isApproved(code, responseCode, qr)) {
        return { approved: true, code };
      }
      console.warn('[Dataphone] cobro no aprobado', method, code, result?.extras);
      const reason = result?.extras?.['ERROR_MESSAGE'] || (responseCode && responseCode !== '00' ? responseCode : undefined);
      const base = qr ? 'El pago con Bre-B no se aprobó' : 'El cobro con tarjeta no se aprobó';
      return {
        approved: false,
        ...(code !== undefined ? { code } : {}),
        message: reason ? `${base}: ${reason}` : `${base}.`
      };
    } catch (error) {
      console.warn('[Dataphone] no se pudo cobrar con el datáfono', error);
      return { approved: false, message: messageOf(error, 'No se pudo cobrar con el datáfono.') };
    }
  }

  /**
   * Manda el recibo a la impresora. `ok` es false si no se pudo (sin impresora, fuera de Android o con un error); `warning`
   * dice qué faltó cuando se imprimió con alguna limitación.
   */
  async print(receipt: Receipt): Promise<DataphonePrintResult> {
    if (!this.canPrint()) {
      return { ok: false };
    }
    try {
      const result = await this.plugin.print({ json: JSON.stringify(receipt) });
      return result?.qrWithoutPermission ? { ok: true, warning: QR_PERMISSION_WARNING } : { ok: true };
    } catch (error) {
      console.warn('[Dataphone] no se pudo imprimir el recibo', error);
      return { ok: false };
    }
  }

  /** Manda el ticket de cierre de turno a la impresora (lo que entregue el backend al cerrar). `false` si no se pudo. */
  async printShiftClosure(ticket: unknown): Promise<boolean> {
    if (!this.canPrint()) {
      return false;
    }
    try {
      await this.plugin.printShiftClosureTicket({ json: JSON.stringify(ticket) });
      return true;
    } catch (error) {
      console.warn('[Dataphone] no se pudo imprimir el cierre de turno', error);
      return false;
    }
  }
}

/**
 * Credibanco responde el resultado del cobro con un código (6000 venta, 8000 QR) y el código de respuesta del autorizador
 * (`RESPONSE_CODE`, "00" = aprobado). En el datáfono, un pago Bre-B aprobado llega con 6000 (no 8000 como en el demo), y
 * el 6000 también llega en un cobro con tarjeta cancelado: por eso, si viene `RESPONSE_CODE`, es lo que decide.
 */
function isApproved(code: number | undefined, responseCode: string | undefined, qr: boolean): boolean {
  if (code !== SELL_APPROVED_CODE && code !== QR_SELL_APPROVED_CODE) {
    return false;
  }
  if (responseCode !== undefined && responseCode !== '' && responseCode !== 'null') {
    return responseCode === '00';
  }
  // sin código del autorizador: solo el código propio del medio de pago
  return code === (qr ? QR_SELL_APPROVED_CODE : SELL_APPROVED_CODE);
}

function messageOf(error: unknown, fallback: string): string {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message ? message : fallback;
}

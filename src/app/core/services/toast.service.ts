import { Injectable, inject } from '@angular/core';
import { ToastController } from '@ionic/angular';

type ToastKind = 'info' | 'success' | 'warning' | 'error';

const ICONS: Record<ToastKind, string> = {
  info: 'information-circle',
  success: 'checkmark-circle',
  warning: 'alert-circle',
  error: 'close-circle'
};

/** Los errores y advertencias duran más (hay que alcanzar a leerlos), como en la app original. */
const DURATION_MS: Record<ToastKind, number> = { info: 2600, success: 2600, warning: 4000, error: 4000 };

/** Avisos de la app: tarjeta blanca con ícono de color según el tipo (estilos en src/theme/app.scss). */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private toastController = inject(ToastController);

  private current?: HTMLIonToastElement;

  /** Aviso neutro. */
  presentToast(message: string): Promise<void> {
    return this.show(message, 'info');
  }

  /** Algo salió bien. */
  presentToastOk(message: string): Promise<void> {
    return this.show(message, 'success');
  }

  /** Algo funcionó con una limitación (por ejemplo, sin conexión). */
  presentToastWarning(message: string): Promise<void> {
    return this.show(message, 'warning');
  }

  /** Algo falló. */
  presentToastError(message: string): Promise<void> {
    return this.show(message, 'error');
  }

  private async show(message: string, kind: ToastKind): Promise<void> {
    await this.current?.dismiss();
    this.current = await this.toastController.create({
      message,
      icon: ICONS[kind],
      duration: DURATION_MS[kind],
      position: 'bottom',
      cssClass: `app-toast app-toast-${kind}`
    });
    await this.current.present();
  }
}

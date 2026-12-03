import { Injectable, inject } from '@angular/core';
import { AlertController } from '@ionic/angular';

type AlertKind = 'info' | 'warning' | 'error';

interface ConfirmOptions {
  title: string;
  /** Cada línea es un párrafo; así el aviso dice qué pasó, qué pasa con lo guardado y qué hacer. */
  lines: string[];
  kind?: AlertKind;
  confirmText: string;
  cancelText?: string;
}

/** Avisos que piden una decisión: misma tarjeta que los toasts, con el color del tipo (estilos en src/theme/app.scss). */
@Injectable({ providedIn: 'root' })
export class AlertService {
  private alertController = inject(AlertController);

  /** Devuelve `true` si el usuario eligió la acción principal. */
  async confirm({ title, lines, kind = 'warning', confirmText, cancelText = 'Cancelar' }: ConfirmOptions): Promise<boolean> {
    let confirmed = false;
    const alert = await this.alertController.create({
      header: title,
      // Texto plano (Ionic lo escapa, así que nada del servidor puede meter HTML): cada línea es un párrafo y la
      // separación la da `white-space: pre-line` en app.scss.
      message: lines.join('\n\n'),
      cssClass: `app-alert app-alert-${kind}`,
      backdropDismiss: false,
      buttons: [
        { text: cancelText, role: 'cancel', cssClass: 'app-alert-cancel' },
        { text: confirmText, cssClass: 'app-alert-confirm', handler: () => { confirmed = true; } }
      ]
    });
    await alert.present();
    await alert.onDidDismiss();
    return confirmed;
  }
}

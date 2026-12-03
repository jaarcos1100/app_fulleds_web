import { Component, signal, inject } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { ModalController, NavController } from '@ionic/angular';
import { AuthService } from '../../../core/services/auth.service';
import { ToastService } from '../../../core/services/toast.service';
import { SettingsDialogComponent } from '../dialogs/settings-dialog.component';

@Component({
  selector: 'app-login',
  standalone: false,
  templateUrl: './login.page.html',
  styleUrl: './login.page.scss'
})
export class LoginPage {
  private auth = inject(AuthService);
  private nav = inject(NavController);
  private toast = inject(ToastService);
  private modalController = inject(ModalController);

  readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(6)] })
  });

  readonly showPassword = signal(false);
  readonly loading = signal(false);
  readonly error = signal('');

  async submit(): Promise<void> {
    if (this.loading()) {
      return;
    }
    this.error.set('');
    const { email, password } = this.form.controls;
    if (email.invalid) {
      this.error.set('Ingresa un correo válido.');
      return;
    }
    if (password.invalid) {
      this.error.set('La contraseña debe tener al menos 6 caracteres.');
      return;
    }

    this.loading.set(true);
    try {
      const mode = await this.auth.login(email.value, password.value);
      password.reset('');
      if (mode === 'offline') {
        void this.toast.presentToastWarning('Sesión iniciada sin conexión (credenciales en caché)');
      } else {
        const name = this.auth.session()?.name;
        void this.toast.presentToastOk(name ? `Bienvenido, ${name}` : 'Sesión iniciada');
      }
      await this.nav.navigateRoot('/island');
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'No fue posible iniciar sesión.');
    } finally {
      this.loading.set(false);
    }
  }

  /** Configuración del equipo (datáfono e impresora de Credibanco). */
  async openSettings(): Promise<void> {
    const modal = await this.modalController.create({ component: SettingsDialogComponent, cssClass: 'fullscreen' });
    await modal.present();
  }
}

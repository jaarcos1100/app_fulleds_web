import { ComponentFixture } from '@angular/core/testing';
import { AuthService } from '../../../core/services/auth.service';
import { Stubs, fakeModal, setup, textOf } from '../../../../testing/component-test';
import { SettingsDialogComponent } from '../dialogs/settings-dialog.component';
import { LoginPage } from './login.page';

describe('LoginPage', () => {
  let fixture: ComponentFixture<LoginPage>;
  let page: LoginPage;
  let stubs: Stubs;
  const auth = { login: vi.fn(), session: vi.fn(() => ({ name: 'Carlos Mesa' }) as { name: string } | null) };

  const fill = (email: string, password: string) => {
    page.form.setValue({ email, password });
  };

  beforeEach(() => {
    auth.login.mockReset();
    ({ fixture, stubs } = setup(LoginPage, [{ provide: AuthService, useValue: auth }]));
    page = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('muestra el formulario y la ayuda del modo de pruebas', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('input[type=email]')).not.toBeNull();
    expect(el.querySelector('input[type=password]')).not.toBeNull();
    expect(textOf(el.querySelector('ion-button'))).toBe('Continuar');
    expect(el.querySelector('.hint')).toBeNull(); // ya no hay texto de modo de pruebas
  });

  it('rechaza un correo inválido sin llamar al servidor', async () => {
    fill('no-es-correo', '123456');
    await page.submit();

    expect(page.error()).toBe('Ingresa un correo válido.');
    expect(auth.login).not.toHaveBeenCalled();
  });

  it('rechaza una contraseña de menos de 6 caracteres', async () => {
    fill('islero@fullcolombia.com', '123');
    await page.submit();

    expect(page.error()).toBe('La contraseña debe tener al menos 6 caracteres.');
    expect(auth.login).not.toHaveBeenCalled();
  });

  it('inicia sesión y pasa a elegir la isla', async () => {
    auth.login.mockResolvedValue('online');
    fill('islero@fullcolombia.com', '123456');

    await page.submit();

    expect(auth.login).toHaveBeenCalledWith('islero@fullcolombia.com', '123456');
    expect(stubs.nav.navigateRoot).toHaveBeenCalledWith('/island');
    expect(page.form.controls.password.value).toBe('');
    expect(stubs.toast.presentToastWarning).not.toHaveBeenCalled();
    expect(stubs.toast.presentToastOk).toHaveBeenCalledWith('Bienvenido, Carlos Mesa');
  });

  it('si no hay nombre, el aviso de éxito es genérico', async () => {
    auth.login.mockResolvedValue('online');
    auth.session.mockReturnValueOnce(null);
    fill('islero@fullcolombia.com', '123456');

    await page.submit();

    expect(stubs.toast.presentToastOk).toHaveBeenCalledWith('Sesión iniciada');
  });

  it('avisa cuando la sesión se inició sin conexión', async () => {
    auth.login.mockResolvedValue('offline');
    fill('islero@fullcolombia.com', '123456');

    await page.submit();

    expect(stubs.toast.presentToastWarning).toHaveBeenCalledWith('Sesión iniciada sin conexión (credenciales en caché)');
    expect(stubs.toast.presentToastOk).not.toHaveBeenCalled(); // sin conexión solo la advertencia, no también el éxito
  });

  it('muestra el error del servidor y no navega', async () => {
    auth.login.mockRejectedValue(new Error('Contraseña incorrecta.'));
    fill('islero@fullcolombia.com', 'otraclave');

    await page.submit();
    fixture.detectChanges();

    expect(textOf(fixture.nativeElement.querySelector('.error'))).toBe('Contraseña incorrecta.');
    expect(stubs.nav.navigateRoot).not.toHaveBeenCalled();
    expect(page.loading()).toBe(false);
  });

  it('el ojo muestra u oculta la contraseña', () => {
    const el: HTMLElement = fixture.nativeElement;
    const toggle = el.querySelector('.toggle') as HTMLButtonElement;
    expect(el.querySelector('input[formcontrolname=password]')?.getAttribute('type')).toBe('password');
    expect(toggle.getAttribute('aria-label')).toBe('Mostrar contraseña');
    expect((toggle.querySelector('ion-icon') as unknown as { name: string }).name).toBe('eye-outline');

    toggle.click();
    fixture.detectChanges();

    expect(el.querySelector('input[formcontrolname=password]')?.getAttribute('type')).toBe('text');
    expect(toggle.getAttribute('aria-label')).toBe('Ocultar contraseña');
    expect((toggle.querySelector('ion-icon') as unknown as { name: string }).name).toBe('eye-off-outline');
  });

  it('tiene un botón de configuración del equipo que abre el diálogo', async () => {
    const button = fixture.nativeElement.querySelector('.settings-btn') as HTMLButtonElement;
    expect(button.getAttribute('aria-label')).toBe('Configuración del equipo');
    const modal = fakeModal('cancel');
    stubs.modal.create.mockResolvedValue(modal);

    await page.openSettings();

    expect(stubs.modal.create).toHaveBeenCalledWith(expect.objectContaining({ component: SettingsDialogComponent }));
    expect(modal.present).toHaveBeenCalled();
  });

  describe('mientras se inicia sesión', () => {
    /** Un inicio de sesión que no termina hasta que la prueba lo decida. */
    const pendingLogin = () => {
      let finish: (mode: 'online' | 'offline') => void = () => undefined;
      auth.login.mockReturnValue(new Promise(resolve => { finish = resolve; }));
      return (mode: 'online' | 'offline' = 'online') => finish(mode);
    };

    it('un spinner reemplaza al botón', async () => {
      const finish = pendingLogin();
      fill('islero@fullcolombia.com', '123456');

      const submitting = page.submit();
      fixture.detectChanges();

      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('.loading ion-spinner')).not.toBeNull();
      expect(el.querySelector('.loading')?.getAttribute('aria-label')).toBe('Iniciando sesión');
      expect(el.querySelector('ion-button')).toBeNull();

      finish();
      await submitting;
    });

    it('al terminar vuelve el botón y desaparece el spinner', async () => {
      auth.login.mockRejectedValue(new Error('Correo o contraseña incorrectos.'));
      fill('islero@fullcolombia.com', '123456');

      await page.submit();
      fixture.detectChanges();

      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('.loading')).toBeNull();
      expect(textOf(el.querySelector('ion-button'))).toBe('Continuar');
      expect(textOf(el.querySelector('.error'))).toBe('Correo o contraseña incorrectos.');
    });

    it('no envía el formulario dos veces (por ejemplo, con Enter)', async () => {
      const finish = pendingLogin();
      fill('islero@fullcolombia.com', '123456');

      const first = page.submit();
      await page.submit();

      expect(auth.login).toHaveBeenCalledTimes(1);
      finish();
      await first;
    });

    it('un campo incompleto se marca con la clase "invalid" (el aspecto lo define el CSS)', async () => {
      fill('no-es-correo', '123456');
      page.form.controls.email.markAsTouched();
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('input[type=email]').classList.contains('invalid')).toBe(true);
      expect(fixture.nativeElement.querySelector('input[type=password]').classList.contains('invalid')).toBe(false);
    });
  });
});

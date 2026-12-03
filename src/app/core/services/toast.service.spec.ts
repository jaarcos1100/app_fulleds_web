import { TestBed } from '@angular/core/testing';
import { ToastController } from '@ionic/angular';
import { ToastService } from './toast.service';

describe('ToastService', () => {
  const makeToast = () => ({ present: vi.fn().mockResolvedValue(undefined), dismiss: vi.fn().mockResolvedValue(true) });
  let controller: { create: ReturnType<typeof vi.fn> };
  let service: ToastService;

  beforeEach(() => {
    controller = { create: vi.fn().mockImplementation(async () => makeToast()) };
    TestBed.configureTestingModule({ providers: [{ provide: ToastController, useValue: controller }] });
    service = TestBed.inject(ToastService);
  });

  const options = () => controller.create.mock.calls[0][0];

  it('muestra un aviso neutro, abajo, con ícono de información', async () => {
    await service.presentToast('Hola');

    expect(options()).toMatchObject({
      message: 'Hola', icon: 'information-circle', position: 'bottom', cssClass: 'app-toast app-toast-info'
    });
    const toast = await controller.create.mock.results[0].value;
    expect(toast.present).toHaveBeenCalled();
  });

  it('un aviso de éxito usa el ícono de check', async () => {
    await service.presentToastOk('Listo');
    expect(options()).toMatchObject({ icon: 'checkmark-circle', cssClass: 'app-toast app-toast-success' });
  });

  it('una advertencia usa el ícono de alerta', async () => {
    await service.presentToastWarning('Cuidado');
    expect(options()).toMatchObject({ icon: 'alert-circle', cssClass: 'app-toast app-toast-warning' });
  });

  it('un error usa el ícono de cierre', async () => {
    await service.presentToastError('Falló');
    expect(options()).toMatchObject({ message: 'Falló', icon: 'close-circle', cssClass: 'app-toast app-toast-error' });
  });

  it('errores y advertencias duran más que los avisos normales', async () => {
    await service.presentToastOk('a');
    await service.presentToastWarning('b');
    await service.presentToastError('c');

    const [ok, warning, error] = controller.create.mock.calls.map(c => c[0].duration);
    expect(warning).toBeGreaterThan(ok);
    expect(error).toBeGreaterThan(ok);
  });

  it('cierra el aviso anterior antes de mostrar uno nuevo', async () => {
    await service.presentToast('Uno');
    const first = await controller.create.mock.results[0].value;

    await service.presentToast('Dos');

    expect(first.dismiss).toHaveBeenCalled();
  });
});

import { fakeModal, setup, textOf } from '../../../testing/component-test';
import { ExitDialogComponent } from '../dialogs/exit-dialog.component';
import { HelpDialogComponent } from '../dialogs/help-dialog.component';
import { ToolbarCustomComponent } from './toolbar-custom.component';

describe('ToolbarCustomComponent', () => {
  const create = (showNav = true) => {
    const ctx = setup(ToolbarCustomComponent);
    ctx.fixture.componentInstance.showNav = showNav;
    ctx.fixture.detectChanges();
    return { ...ctx, toolbar: ctx.fixture.componentInstance };
  };
  const buttons = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLElement>('.fab.mini')).map(b => b.getAttribute('aria-label'));
  const openMenu = (fixture: { nativeElement: HTMLElement; detectChanges(): void }) => {
    (fixture.nativeElement.querySelector('.fab') as HTMLElement).click();
    fixture.detectChanges();
  };

  it('empieza cerrado, solo con el botón principal', () => {
    const { fixture } = create();
    expect(buttons(fixture.nativeElement)).toEqual([]);
  });

  it('al abrirlo ofrece navegación, ayuda y cerrar sesión', () => {
    const { fixture } = create();
    openMenu(fixture);
    expect(buttons(fixture.nativeElement)).toEqual(['Inicio', 'Tanqueos', 'Canastilla', 'Histórico', 'Ayuda', 'Cerrar sesión']);
  });

  it('sin navegación (isla y menú principal) solo ofrece ayuda y cerrar sesión', () => {
    const { fixture } = create(false);
    openMenu(fixture);
    expect(buttons(fixture.nativeElement)).toEqual(['Ayuda', 'Cerrar sesión']);
  });

  it('el botón principal cambia de ícono al abrirse', () => {
    const { fixture } = create();
    const icon = () => (fixture.nativeElement.querySelector('.fab ion-icon') as unknown as { name: string }).name;
    expect(icon()).toBe('list-outline');
    openMenu(fixture);
    expect(icon()).toBe('close');
  });

  it('navega a la opción elegida y se cierra', () => {
    const { fixture, stubs, toolbar } = create();
    openMenu(fixture);

    (fixture.nativeElement.querySelector('[aria-label="Tanqueos"]') as HTMLElement).click();
    fixture.detectChanges();

    expect(stubs.nav.navigateRoot).toHaveBeenCalledWith('/operator/tankers');
    expect(toolbar.open()).toBe(false);
  });

  it('cada opción de navegación va a su ruta', () => {
    const { toolbar, stubs } = create();
    ['/operator', '/operator/basket', '/operator/history'].forEach(url => toolbar.go(url));
    expect(stubs.nav.navigateRoot.mock.calls.map(c => c[0])).toEqual(['/operator', '/operator/basket', '/operator/history']);
  });

  it('abre el diálogo de ayuda', async () => {
    const { toolbar, stubs } = create();
    const modal = fakeModal('cancel');
    stubs.modal.create.mockResolvedValue(modal);

    await toolbar.openHelp();

    expect(stubs.modal.create).toHaveBeenCalledWith(expect.objectContaining({ component: HelpDialogComponent }));
    expect(modal.present).toHaveBeenCalled();
  });

  it('abre el diálogo de cerrar sesión', async () => {
    const { toolbar, stubs } = create();
    stubs.modal.create.mockResolvedValue(fakeModal('cancel'));

    await toolbar.openExit();

    expect(stubs.modal.create).toHaveBeenCalledWith(expect.objectContaining({ component: ExitDialogComponent }));
  });

  it('tiene textos accesibles', () => {
    const { fixture } = create();
    expect(fixture.nativeElement.querySelector('.fab')?.getAttribute('aria-label')).toBe('Menú');
    expect(textOf(fixture.nativeElement.querySelector('.fab'))).toBe('');
  });
});

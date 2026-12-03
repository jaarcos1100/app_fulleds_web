import { TestBed } from '@angular/core/testing';
import { MOCK_ISLANDS } from '../../../core/data/mock-catalog';
import { AuthService } from '../../../core/services/auth.service';
import { setup, textOf } from '../../../../testing/component-test';
import { LobbyPage } from './lobby.page';

describe('LobbyPage', () => {
  beforeEach(() => localStorage.clear());

  it('muestra el mismo menú que la app original, sin "Resumen de Cantidades"', () => {
    const { fixture } = setup(LobbyPage);
    fixture.detectChanges();

    const names = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.option-menu')).map(b => textOf(b));
    expect(names).toEqual(['Tanqueos', 'Histórico de Tanqueos', 'Canastilla']);
    expect(textOf(fixture.nativeElement)).not.toContain('Resumen');
  });

  it('cada opción lleva a su pantalla', () => {
    const { fixture, stubs } = setup(LobbyPage);
    fixture.detectChanges();
    const buttons = fixture.nativeElement.querySelectorAll('.option-menu') as NodeListOf<HTMLElement>;

    buttons[0].click();
    buttons[1].click();
    buttons[2].click();

    expect(stubs.nav.navigateForward.mock.calls.map(c => c[0])).toEqual([
      '/operator/tankers', '/operator/history', '/operator/basket'
    ]);
  });

  it('muestra la isla y el usuario', async () => {
    const { fixture } = setup(LobbyPage);
    const auth = TestBed.inject(AuthService);
    await auth.login('islero@fullcolombia.com', '123456');
    auth.selectIsland(MOCK_ISLANDS[0]);
    fixture.detectChanges();

    expect(textOf(fixture.nativeElement.querySelector('.user-chip'))).toBe('Isla 1 · Juan Perez');
  });
});

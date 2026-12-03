import { Component, inject } from '@angular/core';
import { NavController } from '@ionic/angular';
import { AuthService } from '../../../core/services/auth.service';

interface MenuItem {
  name: string;
  icon: string;
  route: string;
}

@Component({
  selector: 'app-lobby',
  standalone: false,
  templateUrl: './lobby.page.html',
  styleUrl: './lobby.page.scss'
})
export class LobbyPage {
  auth = inject(AuthService);
  private nav = inject(NavController);

  /** Mismo menú que la app original, sin "Resumen de Cantidades" (requiere conexión con las tarjetas). */
  readonly menu: MenuItem[] = [
    { name: 'Tanqueos', icon: 'tankers.svg', route: '/operator/tankers' },
    { name: 'Histórico de Tanqueos', icon: 'history.svg', route: '/operator/history' },
    { name: 'Canastilla', icon: 'pos.svg', route: '/operator/basket' }
  ];

  go(item: MenuItem): void {
    void this.nav.navigateForward(item.route);
  }
}

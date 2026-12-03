import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { ModalController } from '@ionic/angular';
import { ExitDialogComponent } from '../../shared/dialogs/exit-dialog.component';
import { AlertService } from '../services/alert.service';
import { AuthService } from '../services/auth.service';
import { NetworkService } from '../services/network.service';
import { SalesService } from '../services/sales.service';
import { ShiftService } from '../services/shift.service';

/** Solo usuarios con sesión. */
export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.session() ? true : inject(Router).createUrlTree(['/login']);
};

/** Sesión e isla seleccionada (zona de trabajo del islero). */
export const islandGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.session()) {
    return router.createUrlTree(['/login']);
  }
  return auth.island() ? true : router.createUrlTree(['/island']);
};

/**
 * Para empezar una venta: si el token venció y hay internet, no se deja vender y se le dice al islero que su turno
 * venció. Nada se cierra a la fuerza: el islero cierra su turno con las lecturas finales y sus ventas y el cierre suben
 * cuando vuelva a iniciar sesión (cerrar sesión sin cerrar el turno no tendría sentido). Sin internet se deja vender: iniciar sesión sin conexión
 * reutiliza el mismo token y no lo arreglaría.
 */
export const saleGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  if (!auth.tokenExpired() || !inject(NetworkService).online()) {
    return true;
  }
  const modals = inject(ModalController);
  const island = inject(ShiftService).current()?.islandName;
  const pending = inject(SalesService).pendingCount();
  void inject(AlertService).confirm({
    title: 'Tu turno venció',
    kind: 'warning',
    lines: [
      `Tu sesión${island ? ` en ${island}` : ''} expiró y no se pueden registrar más ventas.`,
      pending > 0
        ? `Tienes ${pending} venta${pending === 1 ? '' : 's'} guardada${pending === 1 ? '' : 's'} en este equipo: no se pierde${pending === 1 ? '' : 'n'}.`
        : 'No tienes ventas pendientes por enviar.',
      'Cierra el turno con las lecturas finales de las mangueras. Al volver a iniciar sesión con internet se envían las ventas y el cierre.'
    ],
    confirmText: 'Cerrar turno'
  }).then(confirmed => {
    if (confirmed) {
      void modals.create({ component: ExitDialogComponent, cssClass: 'fullscreen' }).then(modal => modal.present());
    }
  });
  return false;
};

/** El login no se muestra si ya hay sesión. */
export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.session()) {
    return true;
  }
  return router.createUrlTree([auth.island() ? '/operator' : '/island']);
};

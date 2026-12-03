import { Component, Input, signal, inject } from '@angular/core';
import { ModalController, NavController } from '@ionic/angular';
import { ExitDialogComponent } from '../dialogs/exit-dialog.component';
import { HelpDialogComponent } from '../dialogs/help-dialog.component';

/** Botón flotante con el menú de navegación (igual al de la app original). */
@Component({
  selector: 'app-toolbar-custom',
  standalone: false,
  styleUrl: './toolbar-custom.component.scss',
  template: `
    <div class="fab-wrap">
      <button type="button" class="fab" aria-label="Menú" (click)="open.set(!open())">
        <ion-icon [name]="open() ? 'close' : 'list-outline'"></ion-icon>
      </button>
      @if (open()) {
        @if (showNav) {
          <button type="button" class="fab mini" aria-label="Inicio" (click)="go('/operator')"><ion-icon name="home"></ion-icon></button>
          <button type="button" class="fab mini" aria-label="Tanqueos" (click)="go('/operator/tankers')"><ion-icon name="water-outline"></ion-icon></button>
          <button type="button" class="fab mini" aria-label="Canastilla" (click)="go('/operator/basket')"><ion-icon name="basket"></ion-icon></button>
          <button type="button" class="fab mini" aria-label="Histórico" (click)="go('/operator/history')"><ion-icon name="newspaper"></ion-icon></button>
        }
        <button type="button" class="fab mini" aria-label="Ayuda" (click)="openHelp()"><ion-icon name="help-outline"></ion-icon></button>
        <button type="button" class="fab mini" aria-label="Cerrar sesión" (click)="openExit()"><ion-icon name="exit"></ion-icon></button>
      }
    </div>
  `
})
export class ToolbarCustomComponent {
  private nav = inject(NavController);
  private modalController = inject(ModalController);

  /** false en la pantalla de isla y en el menú principal: solo ayuda y cerrar sesión. */
  @Input() showNav = true;

  readonly open = signal(false);

  go(url: string): void {
    this.open.set(false);
    void this.nav.navigateRoot(url);
  }

  async openHelp(): Promise<void> {
    this.open.set(false);
    const modal = await this.modalController.create({ component: HelpDialogComponent, cssClass: 'fullscreen' });
    await modal.present();
  }

  async openExit(): Promise<void> {
    this.open.set(false);
    const modal = await this.modalController.create({ component: ExitDialogComponent, cssClass: 'fullscreen' });
    await modal.present();
  }
}

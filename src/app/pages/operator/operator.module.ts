import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { saleGuard } from '../../core/guards/auth.guard';
import { SharedModule } from '../../shared/shared.module';

import { BasketPage } from './basket/basket.page';
import { AuthorizeSaleDialogComponent } from './dialogs/authorize-sale-dialog.component';
import { NewClientDialogComponent } from './dialogs/new-client-dialog.component';
import { PlateDialogComponent } from './dialogs/plate-dialog.component';
import { QuantityDialogComponent } from './dialogs/quantity-dialog.component';
import { HistoryPage } from './history/history.page';
import { InfoSalePage } from './info-sale/info-sale.page';
import { InvoicePage } from './invoice/invoice.page';
import { LobbyPage } from './lobby/lobby.page';
import { TankersPage } from './tankers/tankers.page';

const routes: Routes = [
  { path: '', component: LobbyPage },
  { path: 'tankers', component: TankersPage, canActivate: [saleGuard] },
  { path: 'info-sale', component: InfoSalePage },
  { path: 'invoice', component: InvoicePage },
  { path: 'basket', component: BasketPage, canActivate: [saleGuard] },
  { path: 'history', component: HistoryPage }
];

@NgModule({
  imports: [SharedModule, RouterModule.forChild(routes)],
  declarations: [
    LobbyPage, TankersPage, InfoSalePage, InvoicePage, BasketPage, HistoryPage,
    AuthorizeSaleDialogComponent, PlateDialogComponent, QuantityDialogComponent, NewClientDialogComponent
  ]
})
export class OperatorModule {}

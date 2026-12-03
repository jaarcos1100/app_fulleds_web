import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { authGuard, guestGuard } from '../../core/guards/auth.guard';
import { SharedModule } from '../../shared/shared.module';
import { ChooseIslandPage } from './choose-island/choose-island.page';
import { SettingsDialogComponent } from './dialogs/settings-dialog.component';
import { LoginPage } from './login/login.page';

const routes: Routes = [
  { path: 'login', component: LoginPage, canActivate: [guestGuard] },
  { path: 'island', component: ChooseIslandPage, canActivate: [authGuard] }
];

@NgModule({
  imports: [SharedModule, RouterModule.forChild(routes)],
  declarations: [LoginPage, ChooseIslandPage, SettingsDialogComponent]
})
export class AuthModule {}

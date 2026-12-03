import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { NgModule, inject, provideAppInitializer } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { RouteReuseStrategy } from '@angular/router';

import { IonApp, IonRouterOutlet, IonicRouteStrategy, iosTransitionAnimation, provideIonicAngular } from '@ionic/angular';

import { AppComponent } from './app.component';
import { AppRoutingModule } from './app-routing.module';
import { authInterceptor } from './core/api/auth.interceptor';
import { AuthService } from './core/services/auth.service';
import { SalesService } from './core/services/sales.service';
import { ShiftService } from './core/services/shift.service';
import { SharedModule } from './shared/shared.module';

@NgModule({
  declarations: [AppComponent],
  imports: [BrowserModule, IonApp, IonRouterOutlet, AppRoutingModule, SharedModule],
  providers: [
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    // Transición de deslizamiento: la pantalla nueva entra opaca por encima. La de Material hace que las dos
    // pantallas se desvanezcan a la vez y se vean mezcladas.
    provideIonicAngular({ navAnimation: iosTransitionAnimation }),
    provideHttpClient(withInterceptors([authInterceptor])),
    // La sesión, los turnos y las ventas guardadas se cargan (es asíncrono) antes de mostrar la primera pantalla: los
    // guards y las pantallas los leen al instante.
    provideAppInitializer(async () => {
      const auth = inject(AuthService);
      const shifts = inject(ShiftService);
      const sales = inject(SalesService);
      await auth.init(); // abre la base local
      await Promise.all([shifts.init(), sales.init()]);
    }),
  ],
  bootstrap: [AppComponent],
})
export class AppModule {}

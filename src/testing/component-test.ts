import { CUSTOM_ELEMENTS_SCHEMA, Provider, Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { provideRouter } from '@angular/router';
import { ModalController, NavController } from '@ionic/angular';
import { ToastService } from '../app/core/services/toast.service';
import { CopPipe } from '../app/shared/pipes/cop.pipe';
import { fakeAuthApi } from './fake-auth-api';

/**
 * Utilidades para probar componentes sin cargar el runtime de Ionic:
 * los elementos `ion-*` se tratan como elementos personalizados y los controladores se reemplazan por simulacros.
 */

export function createStubs() {
  return {
    nav: {
      navigateRoot: vi.fn().mockResolvedValue(true),
      navigateForward: vi.fn().mockResolvedValue(true),
      navigateBack: vi.fn().mockResolvedValue(true)
    },
    modal: {
      create: vi.fn(),
      dismiss: vi.fn().mockResolvedValue(true)
    },
    toast: {
      presentToast: vi.fn().mockResolvedValue(undefined),
      presentToastOk: vi.fn().mockResolvedValue(undefined),
      presentToastWarning: vi.fn().mockResolvedValue(undefined),
      presentToastError: vi.fn().mockResolvedValue(undefined)
    }
  };
}

export type Stubs = ReturnType<typeof createStubs>;

/** Un modal falso que "se cierra" con el rol y los datos indicados. */
export function fakeModal(role: string, data?: unknown) {
  return {
    present: vi.fn().mockResolvedValue(undefined),
    onDidDismiss: vi.fn().mockResolvedValue({ role, data })
  };
}

export function setup<T>(component: Type<T>, extraProviders: Provider[] = []): { fixture: ComponentFixture<T>; stubs: Stubs } {
  const stubs = createStubs();
  TestBed.configureTestingModule({
    declarations: [component, CopPipe],
    imports: [ReactiveFormsModule],
    schemas: [CUSTOM_ELEMENTS_SCHEMA],
    providers: [
      provideRouter([]),
      { provide: NavController, useValue: stubs.nav },
      { provide: ModalController, useValue: stubs.modal },
      { provide: ToastService, useValue: stubs.toast },
      fakeAuthApi().provider,
      ...extraProviders
    ]
  });
  const fixture = TestBed.createComponent(component);
  return { fixture, stubs };
}

/** Texto visible de un elemento, con espacios normalizados. */
export const textOf = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

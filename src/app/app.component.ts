import { Component, inject } from '@angular/core';
import { addIcons } from 'ionicons';
import {
  add, alertCircle, arrowBack, arrowBackOutline, basket, cardOutline, cashOutline, checkmarkCircle, close, closeCircle, cloudUpload, cube,
  cubeOutline, exit, eyeOffOutline, eyeOutline, helpOutline, home, informationCircle, listOutline, newspaper, newspaperOutline, phonePortraitOutline,
  receiptOutline, refreshCircleOutline, removeOutline, settings, waterOutline
} from 'ionicons/icons';
import { SyncService } from './core/services/sync.service';
import { preloadImages } from './core/utils/preload-images';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  standalone: false,
})
export class AppComponent {
  // Se instancia desde el arranque para que escuche la conectividad y sincronice lo pendiente.
  private readonly sync = inject(SyncService);

  constructor() {
    preloadImages();
    addIcons({
      add, alertCircle, arrowBack, arrowBackOutline, basket, cardOutline, cashOutline, checkmarkCircle, close, closeCircle, cloudUpload, cube,
      cubeOutline, exit, eyeOffOutline, eyeOutline, helpOutline, home, informationCircle, listOutline, newspaper, newspaperOutline, phonePortraitOutline,
      receiptOutline, refreshCircleOutline, removeOutline, settings, waterOutline
    });
  }
}

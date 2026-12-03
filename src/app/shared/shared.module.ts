import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import {
  IonButton, IonButtons, IonCheckbox, IonContent, IonHeader, IonIcon, IonSpinner, IonTitle, IonToggle, IonToolbar
} from '@ionic/angular';

import { ConnectionStatusComponent } from './components/connection-status.component';
import { DialogLayoutComponent } from './components/dialog-layout.component';
import { ToolbarCustomComponent } from './components/toolbar-custom.component';
import { ExitDialogComponent } from './dialogs/exit-dialog.component';
import { HelpDialogComponent } from './dialogs/help-dialog.component';
import { HoseReadingsDialogComponent } from './dialogs/hose-readings-dialog.component';
import { HoseVolumeDialogComponent } from './dialogs/hose-volume-dialog.component';
import { ReceiptPreviewDialogComponent } from './dialogs/receipt-preview-dialog.component';
import { SyncPanelDialogComponent } from './dialogs/sync-panel-dialog.component';
import { CopPipe } from './pipes/cop.pipe';

// Componentes Ionic que usa la app (carga standalone: igual en desarrollo y producción).
const IONIC = [IonButton, IonButtons, IonCheckbox, IonContent, IonHeader, IonIcon, IonSpinner, IonTitle, IonToggle, IonToolbar];

const DECLARATIONS = [
  ConnectionStatusComponent,
  DialogLayoutComponent,
  ToolbarCustomComponent,
  ExitDialogComponent,
  HelpDialogComponent,
  HoseReadingsDialogComponent,
  HoseVolumeDialogComponent,
  ReceiptPreviewDialogComponent,
  SyncPanelDialogComponent,
  CopPipe
];

@NgModule({
  imports: [CommonModule, FormsModule, ReactiveFormsModule, ...IONIC],
  declarations: DECLARATIONS,
  exports: [CommonModule, FormsModule, ReactiveFormsModule, ...IONIC, ...DECLARATIONS]
})
export class SharedModule {}

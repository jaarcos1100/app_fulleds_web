import { Injectable, inject } from '@angular/core';
import { PrintProfile } from '../models/receipt';
import { AuthService } from './auth.service';
import { StorageService } from './storage.service';

/**
 * Datos fijos del recibo (encabezado de la estación, resoluciones y bono) guardados en el equipo para imprimir sin
 * conexión. Se bajan del backend al iniciar sesión y al recuperar la conexión (`SyncService`); mientras no se hayan bajado, el recibo sale
 * solo con el nombre de la estación de la sesión.
 */
@Injectable({ providedIn: 'root' })
export class PrintProfileService {
  private storage = inject(StorageService);
  private auth = inject(AuthService);

  /** Los datos de impresión de la organización de la sesión, o los mínimos si todavía no se han descargado. */
  profile(): PrintProfile | undefined {
    const session = this.auth.session();
    const saved = session?.organizationId
      ? this.storage.get<PrintProfile | null>(this.key(session.organizationId), null)
      : null;
    if (saved) {
      return saved;
    }
    return session?.organizationName ? { station: { name: session.organizationName } } : undefined;
  }

  save(organizationId: string, profile: PrintProfile): void {
    this.storage.set(this.key(organizationId), profile);
  }

  private key(organizationId: string): string {
    return `print-profile.${organizationId}`;
  }
}

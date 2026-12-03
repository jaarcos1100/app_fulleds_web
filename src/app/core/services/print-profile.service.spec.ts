import { TestBed } from '@angular/core/testing';
import { PrintProfile } from '../models/receipt';
import { AuthService } from './auth.service';
import { PrintProfileService } from './print-profile.service';

describe('PrintProfileService', () => {
  let service: PrintProfileService;
  let auth: AuthService;

  beforeEach(() => {
    localStorage.clear();
    auth = TestBed.inject(AuthService);
    service = TestBed.inject(PrintProfileService);
  });

  const login = (organizationName?: string) =>
    auth.session.set({ email: 'ana@x.co', name: 'Ana', token: 't', organizationId: 'org-1', ...(organizationName ? { organizationName } : {}) });

  it('sin sesión no hay datos de impresión', () => {
    expect(service.profile()).toBeUndefined();
  });

  it('mientras el backend no los entregue, usa el nombre de la estación de la sesión', () => {
    login('Estación Norte');

    expect(service.profile()).toEqual({ station: { name: 'Estación Norte' } });
  });

  it('lo guardado en el equipo tiene prioridad y es de cada organización', () => {
    login('Estación Norte');
    const saved: PrintProfile = { station: { name: 'Norte', nit: '900123456-7' } };

    service.save('org-1', saved);

    expect(service.profile()).toEqual(saved);
    service.save('org-2', { station: { name: 'Otra' } });
    expect(service.profile()).toEqual(saved);
  });
});

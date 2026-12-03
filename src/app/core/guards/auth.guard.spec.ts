import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { MOCK_ISLANDS } from '../data/mock-catalog';
import { fakeAuthApi } from '../../../testing/fake-auth-api';
import { AuthService } from '../services/auth.service';
import { authGuard, guestGuard, islandGuard } from './auth.guard';

describe('guards', () => {
  let auth: AuthService;
  let router: Router;

  const run = (guard: typeof authGuard) =>
    TestBed.runInInjectionContext(() => guard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot));
  const urlOf = (result: unknown) => router.serializeUrl(result as UrlTree);

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideRouter([]), fakeAuthApi().provider] });
    auth = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
  });

  const signIn = async () => auth.login('islero@fullcolombia.com', '123456');

  describe('authGuard', () => {
    it('sin sesión manda al login', () => {
      expect(urlOf(run(authGuard))).toBe('/login');
    });

    it('con sesión deja pasar', async () => {
      await signIn();
      expect(run(authGuard)).toBe(true);
    });
  });

  describe('islandGuard', () => {
    it('sin sesión manda al login', () => {
      expect(urlOf(run(islandGuard))).toBe('/login');
    });

    it('con sesión pero sin isla manda a elegir la isla', async () => {
      await signIn();
      expect(urlOf(run(islandGuard))).toBe('/island');
    });

    it('con sesión e isla deja pasar', async () => {
      await signIn();
      auth.selectIsland(MOCK_ISLANDS[0]);
      expect(run(islandGuard)).toBe(true);
    });
  });

  describe('guestGuard', () => {
    it('sin sesión muestra el login', () => {
      expect(run(guestGuard)).toBe(true);
    });

    it('con sesión sin isla manda a elegir la isla', async () => {
      await signIn();
      expect(urlOf(run(guestGuard))).toBe('/island');
    });

    it('con sesión e isla manda al menú', async () => {
      await signIn();
      auth.selectIsland(MOCK_ISLANDS[0]);
      expect(urlOf(run(guestGuard))).toBe('/operator');
    });
  });
});

import { TestBed } from '@angular/core/testing';
import { NetworkService } from './network.service';

describe('NetworkService', () => {
  let network: NetworkService;

  beforeEach(() => {
    network = TestBed.inject(NetworkService);
    network.set(true);
  });

  it('cambia el estado y lo notifica', () => {
    const changes: boolean[] = [];
    network.changes$.subscribe(v => changes.push(v));

    network.set(false);
    network.set(true);

    expect(changes).toEqual([false, true]);
    expect(network.online()).toBe(true);
  });

  it('no notifica si el estado no cambia', () => {
    const changes: boolean[] = [];
    network.changes$.subscribe(v => changes.push(v));

    network.set(true);

    expect(changes).toEqual([]);
  });

  it('al volver a primer plano lee el estado real del equipo', () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');

    document.dispatchEvent(new Event('visibilitychange'));

    expect(network.online()).toBe(false);
    onLine.mockRestore();
    visibility.mockRestore();
  });

  it('reacciona a los eventos del navegador', () => {
    window.dispatchEvent(new Event('offline'));
    expect(network.online()).toBe(false);
    window.dispatchEvent(new Event('online'));
    expect(network.online()).toBe(true);
  });
});

import { preloadImages } from './preload-images';

describe('preloadImages', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('pide las imágenes de las pantallas siguientes una sola vez', () => {
    const requested: string[] = [];
    class FakeImage {
      decoding = '';
      set src(value: string) {
        requested.push(value);
      }
    }
    vi.stubGlobal('Image', FakeImage);

    preloadImages();
    preloadImages(); // la segunda llamada no vuelve a pedirlas

    expect(requested).toContain('assets/menu/tankers.svg');
    expect(requested).toContain('assets/fuel/diesel.png');
    expect(requested.length).toBeGreaterThan(10);
    expect(requested.length).toBe(new Set(requested).size);
  });
});

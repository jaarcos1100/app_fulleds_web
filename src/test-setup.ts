// Polyfills for running unit tests under jsdom (the default Vitest environment).
// Ionic components such as ion-menu and ion-split-pane query `window.matchMedia`,
// which jsdom does not implement.
if (!window.matchMedia) {
  window.matchMedia = (query: string): MediaQueryList =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }) as MediaQueryList;
}

// ion-icon descarga su SVG con fetch/URL, lo que no existe en jsdom y llena la consola de errores.
// Se registra un elemento vacío antes de que Ionic registre el suyo.
if (!customElements.get('ion-icon')) {
  customElements.define('ion-icon', class extends HTMLElement {});
}

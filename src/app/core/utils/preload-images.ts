/** Imágenes de las pantallas siguientes (se usan por ruta desde las plantillas, no desde el CSS). */
const IMAGES = [
  'menu/tankers.svg', 'menu/history.svg', 'menu/pos.svg',
  'summary/pump.svg',
  'fuel/gasoline.png', 'fuel/diesel.png', 'fuel/urea.png',
  'choose-plaque/full.png', 'choose-plaque/signo-de-dolar.png', 'choose-plaque/combustible.png',
  'history/fuel.svg', 'history/basket.svg', 'basket/search.svg'
];

/** Referencias para que el navegador no descarte las imágenes de la memoria. */
const loaded: HTMLImageElement[] = [];

/**
 * Carga en segundo plano las imágenes de las pantallas siguientes (mientras el islero está en el login),
 * para que al abrir el menú, los tanqueos o la factura ya estén listas.
 */
export function preloadImages(): void {
  if (loaded.length > 0) {
    return;
  }
  for (const path of IMAGES) {
    const img = new Image();
    img.decoding = 'async';
    img.src = `assets/${path}`;
    loaded.push(img);
  }
}

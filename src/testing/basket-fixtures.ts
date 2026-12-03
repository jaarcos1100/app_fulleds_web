import { RawBasketItem } from '../app/core/api/basket-api.service';
import { BasketProduct } from '../app/core/models';

/** Artículos de canastilla con la misma forma que devuelve `GET /station/canastilla/:idOrganization/catalog`. */
export const rawBasketItem = (id: string, name: string | null, price: number | string | null = 2500, quantity: number | null = 10): RawBasketItem => ({
  _id: id,
  product: name === null ? null : { name },
  unit_value: price,
  quantity,
  available: quantity === null ? undefined : quantity > 0
});

/** Productos ya convertidos, con 19 % de impuesto para probar los totales. */
export const SAMPLE_BASKET: BasketProduct[] = ([
  ['Agua 600ml', 2500], ['Gaseosa 400ml', 3500], ['Aceite 20W50', 28000], ['Aditivo gasolina', 22000],
  ['Papas fritas', 3000], ['Galletas', 2000], ['Café', 3000], ['Limpiaparabrisas', 12000],
  ['Refrigerante 1.5L', 6500], ['Energizante', 5500], ['Agua destilada', 7000], ['Ambientador', 9000]
] as [string, number][]).map(([name, price], i) => ({ id: `item-${i + 1}`, name, price, tax: 0.19 }));

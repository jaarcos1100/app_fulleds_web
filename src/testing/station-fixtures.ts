import { RawHose, RawIsle, RawPump } from '../app/core/api/station-api.service';

/** Datos de islas con la misma forma que devuelve `GET /station/list/:idOrganization`. */

/** `id` o `name` en null reproducen una manguera sin configurar (el backend las crea sin id ni artículo). */
export const rawHose = (id: number | null, name: string | null, price: number | string | null = 11800, position = 0): RawHose => ({
  id_hose: id,
  position,
  item: name === null ? null : { unit_value: price, product: { name } }
});

export const rawPump = (id: number, sides: RawHose[][]): RawPump => ({
  id_pump: id,
  sides: sides.map((hoses, index) => ({ id_side: id * 10 + index + 1, hoses }))
});

export const rawIsle = (id: number, name: string, pumps: RawPump[], status = 1): RawIsle => ({
  id_isle: id, name, status, pumps
});

/** Una estación completa: una isla con un surtidor de 4 mangueras (2 por lado). */
export const sampleIsles = (): RawIsle[] => [
  rawIsle(1, 'Isla 1', [
    rawPump(100, [
      [rawHose(121, 'DIESEL', 11800, 0), rawHose(122, 'GASOLINA CORRIENTE', 15200, 1)],
      [rawHose(124, 'DIESEL', 11800, 0), rawHose(123, 'GASOLINA CORRIENTE', 15200, 1)]
    ])
  ])
];

import { rawHose, rawIsle, rawPump, sampleIsles } from '../../../testing/station-fixtures';
import { fuelKeyOf, mapIslands } from './station-mapper';

describe('fuelKeyOf', () => {
  it.each([
    ['GASOLINA CORRIENTE', 'gasolina'],
    ['Gasolina Extra', 'gasolina'],
    ['  gasolina ', 'gasolina'],
    ['UREA', 'urea'],
    ['Urea Agrícola', 'urea'],
    ['DIESEL', 'diesel'],
    ['ACPM', 'diesel'],
    ['BIODIESEL B10', 'diesel'],
    ['Cualquier otra cosa', 'diesel']
  ])('"%s" es %s', (name, expected) => {
    expect(fuelKeyOf(name)).toBe(expected);
  });
});

describe('mapIslands', () => {
  it('convierte una estación completa a las islas de la app', () => {
    expect(mapIslands(sampleIsles())).toEqual([{
      id: 1,
      name: 'Isla 1',
      info: '4 mangueras · 1 surtidor',
      pumps: [{
        id: 100,
        sides: [
          [{ id: 121, product: 'DIESEL', fuel: 'diesel', price: 11800 }, { id: 122, product: 'GASOLINA CORRIENTE', fuel: 'gasolina', price: 15200 }],
          [{ id: 124, product: 'DIESEL', fuel: 'diesel', price: 11800 }, { id: 123, product: 'GASOLINA CORRIENTE', fuel: 'gasolina', price: 15200 }]
        ]
      }]
    }]);
  });

  it('el precio sale del artículo (unit_value), también si viene como texto', () => {
    const [island] = mapIslands([rawIsle(1, 'I', [rawPump(1, [[rawHose(1, 'DIESEL', '12345.5')], []])])]);
    expect(island.pumps[0].sides[0][0].price).toBe(12345.5);
  });

  it('ordena las islas por número y las mangueras por posición dentro del lado', () => {
    const islands = mapIslands([
      rawIsle(3, 'C', [rawPump(1, [[rawHose(1, 'DIESEL')], []])]),
      rawIsle(1, 'A', [rawPump(2, [[rawHose(20, 'DIESEL', 1000, 2), rawHose(10, 'UREA', 1000, 1)], []])])
    ]);

    expect(islands.map(i => i.name)).toEqual(['A', 'C']);
    expect(islands[0].pumps[0].sides[0].map(h => h.id)).toEqual([10, 20]);
  });

  it('conserva el orden de los lados: el primero es el lado 1', () => {
    const [island] = mapIslands([rawIsle(1, 'I', [rawPump(1, [[rawHose(1, 'DIESEL')], [rawHose(2, 'UREA')]])])]);
    expect(island.pumps[0].sides.map(side => side.map(h => h.id))).toEqual([[1], [2]]);
  });

  it('no ofrece las islas desactivadas (status 2)', () => {
    const islands = mapIslands([
      rawIsle(1, 'Activa', [rawPump(1, [[rawHose(1, 'DIESEL')], []])], 1),
      rawIsle(2, 'Apagada', [rawPump(2, [[rawHose(2, 'DIESEL')], []])], 2)
    ]);
    expect(islands.map(i => i.name)).toEqual(['Activa']);
  });

  it('una isla sin estado se considera activada', () => {
    const isle = rawIsle(1, 'Sin estado', [rawPump(1, [[rawHose(1, 'DIESEL')], []])]);
    delete isle.status;
    expect(mapIslands([isle])).toHaveLength(1);
  });

  describe('mangueras sin configurar (el backend las crea sin id ni artículo)', () => {
    it.each([
      ['sin número', rawHose(null, 'DIESEL')],
      ['sin artículo', rawHose(5, null)],
      ['con el artículo sin nombre', rawHose(5, '   ')],
      ['sin precio', rawHose(5, 'DIESEL', null)],
      ['con precio cero', rawHose(5, 'DIESEL', 0)],
      ['con precio negativo', rawHose(5, 'DIESEL', -100)],
      ['con precio que no es un número', rawHose(5, 'DIESEL', 'abc')]
    ])('se descarta la manguera %s', (_name, hose) => {
      const [island] = mapIslands([rawIsle(1, 'I', [rawPump(1, [[hose, rawHose(9, 'UREA')], []])])]);
      expect(island.pumps[0].sides[0].map(h => h.id)).toEqual([9]);
    });

    it('el número 0 es un número válido de manguera', () => {
      const [island] = mapIslands([rawIsle(1, 'I', [rawPump(1, [[rawHose(0, 'DIESEL')], []])])]);
      expect(island.pumps[0].sides[0][0].id).toBe(0);
    });

    it('un surtidor sin mangueras usables no se ofrece, y una isla sin surtidores usables tampoco', () => {
      const islands = mapIslands([
        rawIsle(1, 'Sin configurar', [rawPump(1, [[rawHose(null, null)], [rawHose(null, null)]])]),
        rawIsle(2, 'Mixta', [
          rawPump(2, [[rawHose(null, null)], []]),
          rawPump(3, [[rawHose(30, 'DIESEL')], []])
        ])
      ]);

      expect(islands.map(i => i.name)).toEqual(['Mixta']);
      expect(islands[0].pumps.map(p => p.id)).toEqual([3]);
    });

    it('una isla sin surtidores no se ofrece', () => {
      expect(mapIslands([rawIsle(1, 'Vacía', [])])).toEqual([]);
      expect(mapIslands([{ id_isle: 1, name: 'Sin pumps' }])).toEqual([]);
    });
  });

  it('el texto de la isla usa singular y plural', () => {
    const [one] = mapIslands([rawIsle(1, 'I', [rawPump(1, [[rawHose(1, 'DIESEL')], []])])]);
    const [many] = mapIslands([rawIsle(1, 'I', [
      rawPump(1, [[rawHose(1, 'DIESEL'), rawHose(2, 'UREA', 1000, 1)], [rawHose(3, 'DIESEL')]]),
      rawPump(2, [[rawHose(4, 'DIESEL')], []])
    ])]);

    expect(one.info).toBe('1 manguera · 1 surtidor');
    expect(many.info).toBe('4 mangueras · 2 surtidores');
  });

  it('una lista vacía da una lista vacía y no modifica la original', () => {
    expect(mapIslands([])).toEqual([]);
    const original = [rawIsle(2, 'B', []), rawIsle(1, 'A', [])];
    mapIslands(original);
    expect(original.map(i => i.id_isle)).toEqual([2, 1]);
  });
});

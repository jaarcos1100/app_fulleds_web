import { HoseReading, Island } from '../models';
import { islandHoses, parseReading, volumesOf } from './hose-readings';

describe('parseReading', () => {
  it.each([
    ['1500', 1500],
    ['1500.75', 1500.75],
    [' 1500,75 ', 1500.75],
    ['0', 0]
  ])('"%s" → %s', (text, value) => {
    expect(parseReading(text)).toBe(value);
  });

  it.each(['', 'abc', '12a', '-5', '1.2.3', '.5', '5.'])('"%s" no es una lectura válida', text => {
    expect(parseReading(text)).toBeNull();
  });
});

describe('islandHoses', () => {
  const island: Island = {
    id: 1, name: 'Isla 1', info: '',
    pumps: [{ id: 100, name: 'Surtidor_1', sides: [[{ id: 121, key: 'h-121', product: 'DIESEL', fuel: 'diesel', price: 1 }], [{ id: 122, product: 'GASOLINA', fuel: 'gasolina', price: 1 }]] }]
  };

  it('lista las mangueras con su surtidor, lado y producto, y su id del servidor si lo tienen', () => {
    expect(islandHoses(island)).toEqual([
      {
        id: 121, key: 'h-121', pumpId: 100, pumpName: 'Surtidor_1', side: 0, product: 'DIESEL', fuel: 'diesel',
        label: 'Surtidor_1 · Lado 1 · DIESEL · Manguera 121'
      },
      {
        id: 122, pumpId: 100, pumpName: 'Surtidor_1', side: 1, product: 'GASOLINA', fuel: 'gasolina',
        label: 'Surtidor_1 · Lado 2 · GASOLINA · Manguera 122'
      }
    ]);
  });

  it('un surtidor sin nombre se llama por su número', () => {
    const unnamed: Island = { ...island, pumps: [{ ...island.pumps[0], name: undefined }] };
    expect(islandHoses(unnamed)[0].label).toContain('Surtidor 100');
  });
});

describe('volumesOf', () => {
  const readings: HoseReading[] = [
    { hoseId: 121, hoseKey: 'h-121', initial: 1000, final: 1010.5 },
    { hoseId: 122, initial: 500, final: 510 },
    { hoseId: 123, hoseKey: 'h-123', initial: 700 }
  ];

  it('arma las lecturas que recibe el servidor, solo de mangueras con id del servidor', () => {
    expect(volumesOf(readings, 'initial')).toEqual([{ hose: 'h-121', volume: 1000 }, { hose: 'h-123', volume: 700 }]);
  });

  it('las finales omiten las mangueras que aún no tienen lectura final', () => {
    expect(volumesOf(readings, 'final')).toEqual([{ hose: 'h-121', volume: 1010.5 }]);
  });

  it('sin lecturas no hay nada que enviar', () => {
    expect(volumesOf(undefined, 'initial')).toEqual([]);
  });
});

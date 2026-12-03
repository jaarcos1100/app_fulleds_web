import { listChanges } from './list-changes';

interface Item { id: string; value: number }

describe('listChanges', () => {
  const a: Item = { id: 'a', value: 1 };
  const b: Item = { id: 'b', value: 2 };
  const c: Item = { id: 'c', value: 3 };
  const idOf = (item: Item) => item.id;

  it('sin cambios no hay nada que guardar', () => {
    expect(listChanges([a, b], [a, b], idOf)).toEqual({ changed: [], removed: [] });
  });

  it('lo agregado y lo modificado (objeto nuevo) se guarda; lo que no cambió, no', () => {
    const b2 = { ...b, value: 20 };
    expect(listChanges([a, b], [a, b2, c], idOf)).toEqual({ changed: [b2, c], removed: [] });
  });

  it('dice qué ids se quitaron', () => {
    expect(listChanges([a, b, c], [b], idOf)).toEqual({ changed: [], removed: ['a', 'c'] });
  });
});

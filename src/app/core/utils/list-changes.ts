/** Qué cambió entre dos versiones de una lista: lo nuevo o modificado, y los ids que ya no están. */
export interface ListChanges<T> {
  changed: T[];
  removed: string[];
}

/**
 * Compara dos versiones de una lista inmutable (cada cambio crea un objeto nuevo y lo demás conserva la misma
 * referencia), para guardar en el equipo solo lo que cambió en lugar de reescribir todo.
 */
export function listChanges<T>(before: readonly T[], after: readonly T[], idOf: (item: T) => string): ListChanges<T> {
  const previous = new Map(before.map(item => [idOf(item), item]));
  const kept = new Set(after.map(idOf));
  return {
    changed: after.filter(item => previous.get(idOf(item)) !== item),
    removed: [...previous.keys()].filter(id => !kept.has(id))
  };
}

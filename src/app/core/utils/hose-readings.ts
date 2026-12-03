import { FuelKey, HoseReading, HoseVolume, Island } from '../models';

/** Lo máximo que una manguera despacha en un turno; más que esto es una lectura mal digitada (el mismo límite de FullEDS). */
export const MAX_SHIFT_GALLONS = 20000;

/** Una manguera de la isla con el lugar donde está (surtidor y lado) y cómo se le nombra al islero. */
export interface IslandHose {
  id: number;
  key?: string;
  pumpId: number;
  pumpName: string;
  /** 0 = lado 1, 1 = lado 2. */
  side: number;
  product: string;
  fuel: FuelKey;
  /** Nombre completo para los mensajes: surtidor, lado, producto y número. */
  label: string;
}

/** Las mangueras de la isla, de surtidor en surtidor y de lado en lado. */
export function islandHoses(island: Island): IslandHose[] {
  return island.pumps.flatMap(pump => {
    const pumpName = pump.name ?? `Surtidor ${pump.id}`;
    return pump.sides.flatMap((side, index) => side.map(hose => ({
      id: hose.id,
      ...(hose.key ? { key: hose.key } : {}),
      pumpId: pump.id,
      pumpName,
      side: index,
      product: hose.product,
      fuel: hose.fuel,
      label: `${pumpName} · Lado ${index + 1} · ${hose.product} · Manguera ${hose.id}`
    })));
  });
}

/** Lo escrito por el islero → galones, o null si no es un número válido (acepta coma como separador decimal). */
export function parseReading(text: string): number | null {
  const clean = text.trim().replace(',', '.');
  return /^\d+(\.\d+)?$/.test(clean) ? Number(clean) : null;
}

/** Las lecturas de un turno como las recibe el servidor (solo las mangueras que existen allá y ya tienen esa lectura). */
export function volumesOf(readings: HoseReading[] | undefined, which: 'initial' | 'final'): HoseVolume[] {
  return (readings ?? []).flatMap(reading => {
    const volume = reading[which];
    return reading.hoseKey && volume !== undefined ? [{ hose: reading.hoseKey, volume }] : [];
  });
}

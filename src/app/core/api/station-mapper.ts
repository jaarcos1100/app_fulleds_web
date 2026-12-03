import { FuelKey, Hose, Island, Pump } from '../models';
import type { RawHose, RawIsle, RawSide } from './station-api.service';

/**
 * Tipo de combustible según el nombre del producto, igual que la app original: los que empiezan por
 * GASOLINA o UREA tienen su color e ícono; cualquier otro (diésel, ACPM, biodiésel...) usa el de diésel.
 */
export function fuelKeyOf(productName: string): FuelKey {
  const name = productName.trim().toUpperCase();
  if (name.startsWith('GASOLINA')) {
    return 'gasolina';
  }
  if (name.startsWith('UREA')) {
    return 'urea';
  }
  return 'diesel';
}

/** Una manguera solo se puede usar si tiene número, artículo con nombre y precio mayor a cero. */
function mapHose(raw: RawHose): Hose | null {
  const name = raw.item?.product?.name?.trim();
  const price = Number(raw.item?.unit_value);
  if (raw.id_hose === undefined || raw.id_hose === null || !name || !Number.isFinite(price) || price <= 0) {
    return null;
  }
  return { id: raw.id_hose, key: raw._id, product: name, fuel: fuelKeyOf(name), price };
}

function mapSide(raw: RawSide): Hose[] {
  return [...(raw.hoses ?? [])]
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map(mapHose)
    .filter((hose): hose is Hose => hose !== null);
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * Convierte las islas del backend a las de la app: deja solo las activadas, y en ellas solo las mangueras
 * que ya se pueden usar (configuradas). Una isla sin ninguna manguera utilizable no se ofrece.
 */
export function mapIslands(isles: RawIsle[]): Island[] {
  return [...isles]
    .filter(isle => isle.status !== 2)
    .sort((a, b) => a.id_isle - b.id_isle)
    .map((isle): Island => {
      const pumps: Pump[] = (isle.pumps ?? [])
        .map(pump => ({ id: pump.id_pump, key: pump._id, name: pump.name?.trim() || undefined, sides: (pump.sides ?? []).map(mapSide) }))
        .filter(pump => pump.sides.some(side => side.length > 0));
      const hoses = pumps.reduce((total, pump) => total + pump.sides.reduce((sum, side) => sum + side.length, 0), 0);
      return {
        id: isle.id_isle,
        key: isle._id,
        name: isle.name,
        info: `${plural(hoses, 'manguera', 'mangueras')} · ${plural(pumps.length, 'surtidor', 'surtidores')}`,
        pumps,
        occupied: isle.occupied ? { user: isle.occupied.user ?? '', since: isle.occupied.since ?? '' } : undefined
      };
    })
    .filter(isle => isle.pumps.length > 0);
}

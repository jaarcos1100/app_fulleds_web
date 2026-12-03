/** Desfase de Colombia (UTC-5): el backend guarda la hora local de Colombia escrita como si fuera UTC. */
const COLOMBIA_OFFSET_MS = 5 * 60 * 60 * 1000;

/**
 * El backend guarda las fechas de los turnos con el desfase de Colombia ya aplicado (la hora local escrita como si
 * fuera UTC). Por eso se leen con los campos UTC: con la zona del teléfono se restarían otras 5 horas.
 */
export function formatServerTime(value: string | number | Date | null | undefined): string {
  const date = serverDate(value);
  return date ? date.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }) : '';
}

/**
 * Desde cuándo, para los avisos de turno abierto: "las 8:30 a. m." si fue hoy (en Colombia), y con la fecha si fue otro
 * día ("el 12/11 a las 9:36 a. m.", con el año si es de otro año). Sin la fecha, un turno que quedó abierto hace días
 * parecía de hoy. Vacío si la fecha no es válida.
 */
export function formatServerSince(value: string | number | Date | null | undefined, now: Date = new Date()): string {
  const date = serverDate(value);
  if (!date) {
    return '';
  }
  const time = formatServerTime(date);
  const today = new Date(now.getTime() - COLOMBIA_OFFSET_MS);
  const sameYear = date.getUTCFullYear() === today.getUTCFullYear();
  if (sameYear && date.getUTCMonth() === today.getUTCMonth() && date.getUTCDate() === today.getUTCDate()) {
    return `las ${time}`;
  }
  const day = `${date.getUTCDate()}/${date.getUTCMonth() + 1}${sameYear ? '' : `/${date.getUTCFullYear()}`}`;
  return `el ${day} a las ${time}`;
}

function serverDate(value: string | number | Date | null | undefined): Date | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

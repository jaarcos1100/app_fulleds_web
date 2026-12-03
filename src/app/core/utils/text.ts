/** Nombre completo de un cliente: nombres y apellido, sin espacios de más. */
export function clientName(names?: string | null, lastName?: string | null): string {
  return [names, lastName].map(part => part?.trim()).filter(Boolean).join(' ');
}

/** Texto para comparar al buscar: minúsculas, sin tildes y con los espacios repetidos unidos ("Pérez  SAS" → "perez sas"). */
export function normalizeSearch(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

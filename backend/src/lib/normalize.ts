/** "Manchas", "MANCHAS" y "Mánchas " → "manchas". Se usa para evitar duplicados. */
export const normalizeName = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();

export const slugify = (s: string): string =>
  normalizeName(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120) || 'item';

export const normalizeSku = (s: string): string => s.trim().toUpperCase();

/**
 * Comparación flexible de nombres: además de mayúsculas y tildes ignora espacios y signos.
 * "La Roche Posay" = "La Roche-Posay", "Loreal" = "L'Oréal", "Dr Althea" = "Dr. Althea".
 */
export const looseKey = (s: string): string => normalizeName(s).replace(/[^a-z0-9]/g, '');

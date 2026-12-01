/** "Manchas", "MANCHAS" y "Mánchas " → "manchas". Se usa para evitar duplicados. */
export const normalizeName = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();

export const slugify = (s: string): string =>
  normalizeName(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120) || 'item';

export const normalizeSku = (s: string): string => s.trim().toUpperCase();

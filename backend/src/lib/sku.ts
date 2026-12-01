import { normalizeName } from './normalize';

const STOP = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'y', 'con', 'para', 'en', 'the', 'and', 'of', 'for', 'with']);

/** Sugiere un SKU: MARCA(3)-PRODUCTO(4)-PRESENTACIÓN, ej. CER-LIMP-20OZ. */
export function buildSku(brand: string | null | undefined, product: string, presentation: string): string {
  const brandWords = new Set(normalizeName(brand ?? '').split(/[^a-z0-9]+/).filter(Boolean));
  const b = normalizeName(brand ?? '').replace(/[^a-z0-9]/g, '').slice(0, 3);
  const word = normalizeName(product).split(/[^a-z0-9]+/).find((w) => w && !STOP.has(w) && !brandWords.has(w)) ?? 'prod';
  const p = normalizeName(presentation).replace(/[^a-z0-9]/g, '').slice(0, 10);
  return [b, word.slice(0, 4), p].filter(Boolean).join('-').toUpperCase();
}

/** Agrega -2, -3... hasta que no choque con los SKU existentes. */
export async function uniqueSku(base: string, exists: (sku: string) => Promise<boolean>, taken = new Set<string>()) {
  for (let i = 1; ; i++) {
    const sku = i === 1 ? base : `${base}-${i}`;
    if (!taken.has(sku) && !(await exists(sku))) return sku;
  }
}

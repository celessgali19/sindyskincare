const q = new Intl.NumberFormat('es-GT', { style: 'currency', currency: 'GTQ', minimumFractionDigits: 2 });
/** Q1,234.50 */
export const money = (n: number) => q.format(n);
export const priceRange = (min: number, max: number) => (min === max ? money(min) : `${money(min)} – ${money(max)}`);
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

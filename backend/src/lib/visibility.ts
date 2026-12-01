import type { Request } from 'express';

/** Los operadores no ven costos ni ganancias: se eliminan de la respuesta. */
export function hideCosts<T>(req: Request, data: T): T {
  if (req.user?.role === 'ADMIN') return data;
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(strip);
    if (v && typeof v === 'object' && !(v instanceof Date) && v.constructor === Object) {
      return Object.fromEntries(Object.entries(v).filter(([k]) => !/cost|profit|margin/i.test(k)).map(([k, x]) => [k, strip(x)]));
    }
    return v;
  };
  return strip(data) as T;
}

import type { Request } from 'express';
import { z, type ZodTypeAny } from 'zod';
import { badRequest } from '../lib/http';
import { gtDay, gtDayEnd, gtDayStart } from '../services/inventory';

export function parse<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) throw badRequest('Datos inválidos', r.error.flatten().fieldErrors);
  return r.data;
}
export const body = <T extends ZodTypeAny>(req: Request, schema: T) => parse(schema, req.body);
export const query = <T extends ZodTypeAny>(req: Request, schema: T) => parse(schema, req.query);

// Esquemas reutilizables
export const money = z.coerce.number().min(0).max(9_999_999).multipleOf(0.01);
/** Monto opcional: vacío o null = sin dato (no se convierte en Q0). */
export const optMoney = z.preprocess((v) => (v === '' || v === undefined ? null : v), money.nullable());
// Fecha opcional: undefined = no cambiar, '' o null = sin fecha, otro valor = fecha.
// Ojo: z.coerce.date() convierte null en 1970-01-01, por eso null/'' se resuelven antes.
export const optDate = z
  .union([z.null(), z.literal(''), z.coerce.date()])
  .optional()
  .transform((v) => (v instanceof Date ? v : v === undefined ? undefined : null));
export const pagination = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(),
});

/**
 * Fecha final de una vigencia (ofertas, cupones, banners). Si llega sin hora (AAAA-MM-DD) o a las
 * 00:00 de Guatemala, vale hasta el final de ese día (23:59:59): "hasta el 15" incluye el 15.
 */
export const optEndDate = z
  .union([z.null(), z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.coerce.date()])
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    if (v === null || v === '') return null;
    if (typeof v === 'string') return gtDayEnd(v);
    return gtDayStart(gtDay(v)).getTime() === v.getTime() ? gtDayEnd(gtDay(v)) : v;
  });

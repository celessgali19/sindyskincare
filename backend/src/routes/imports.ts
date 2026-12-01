import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { ah, badRequest, HttpError, idParam } from '../lib/http';
import { body } from '../middleware/validate';
import { audit } from '../lib/audit';
import { hideCosts } from '../lib/visibility';
import { AlreadyProcessed, applyImport, buildTemplate, readSheet, validateEntries, validateProducts, type ImportKind, type RowResult } from '../services/excel';

const r = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, f, cb) => cb(null, /\.xlsx$/i.test(f.originalname)),
});
const kindOf = (s: string): ImportKind => {
  if (s === 'products') return 'PRODUCTS';
  if (s === 'stock') return 'STOCK_ENTRIES';
  throw badRequest('Tipo de carga inválido');
};

r.get('/templates/:kind', ah(async (req, res) => {
  const kind = kindOf(req.params.kind);
  // La plantilla de productos solo le sirve a quien puede cargar productos.
  if (kind === 'PRODUCTS' && req.user!.role !== 'ADMIN') throw new HttpError(403, 'Solo un administrador puede cargar productos');
  const buf = await buildTemplate(kind);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="plantilla-${req.params.kind === 'products' ? 'productos' : 'entradas'}.xlsx"`);
  res.send(buf);
}));

// Paso 1: subir y validar. No modifica inventario.
r.post('/:kind/preview', upload.single('file'), ah(async (req, res) => {
  const kind = kindOf(req.params.kind);
  if (kind === 'PRODUCTS' && req.user!.role !== 'ADMIN') throw new HttpError(403, 'Solo un administrador puede cargar productos');
  if (!req.file) throw badRequest('Adjunta un archivo .xlsx');
  let rows;
  try {
    rows = await readSheet(req.file.buffer, kind);
  } catch (e) {
    throw badRequest((e as Error).message);
  }
  if (!rows.length) throw badRequest('El archivo no tiene filas con datos');
  const results = kind === 'PRODUCTS' ? await validateProducts(rows) : await validateEntries(rows);
  const ok = results.filter((x) => x.ok).length;
  const batch = await prisma.importBatch.create({
    data: { type: kind, fileName: req.file.originalname.slice(0, 255), rowsTotal: results.length, rowsOk: ok, rowsError: results.length - ok, userId: req.user!.id, payload: results as object[], errors: results.filter((x) => !x.ok).map((x) => ({ row: x.row, errors: x.errors })) },
  });
  res.json(hideCosts(req, { batchId: batch.id, total: results.length, ok, withErrors: results.length - ok, rows: results }));
}));

// Paso 2: confirmar. Aplica solo las filas válidas, en una transacción.
r.post('/:id/commit', ah(async (req, res) => {
  const id = idParam(req);
  const { includePartial } = body(req, z.object({ includePartial: z.boolean().default(false) }));
  const batch = await prisma.importBatch.findUnique({ where: { id } });
  if (!batch || batch.userId !== req.user!.id) throw new HttpError(404, 'Carga no encontrada');
  if (batch.status !== 'PREVIEW') throw badRequest('Esta carga ya fue procesada');
  if (Date.now() - batch.createdAt.getTime() > 60 * 60 * 1000) throw badRequest('La vista previa expiró, sube el archivo de nuevo');
  if (batch.rowsError > 0 && !includePartial) throw badRequest('Hay filas con errores. Corrígelas o confirma cargar solo las válidas');
  try {
    const applied = await applyImport(batch.type, batch.payload as unknown as RowResult[], req.user!.id, id);
    await audit(req, 'import', 'import_batch', id, { type: batch.type, applied });
    res.json({ applied });
  } catch (e) {
    if (e instanceof AlreadyProcessed) throw badRequest(e.message);
    // Solo se marca como fallida si sigue pendiente (nunca se pisa una carga ya completada).
    await prisma.importBatch.updateMany({ where: { id, status: 'PREVIEW' }, data: { status: 'FAILED' } });
    throw badRequest(`No se aplicó ningún cambio: ${(e as Error).message}`);
  }
}));

r.get('/', ah(async (_req, res) => {
  res.json(await prisma.importBatch.findMany({ select: { id: true, type: true, fileName: true, status: true, rowsTotal: true, rowsOk: true, rowsError: true, createdAt: true, user: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 50 }));
}));

export default r;

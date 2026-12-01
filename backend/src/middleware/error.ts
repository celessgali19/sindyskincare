import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import multer from 'multer';
import { HttpError } from '../lib/http';
import { isProd } from '../config/env';

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }
  if (err instanceof multer.MulterError) {
    const msg: Partial<Record<multer.ErrorCode, string>> = {
      LIMIT_FILE_SIZE: 'El archivo pesa demasiado (imágenes: máximo 5 MB; Excel: máximo 10 MB)',
      LIMIT_FILE_COUNT: 'Demasiados archivos a la vez',
      LIMIT_UNEXPECTED_FILE: 'Campo de archivo inesperado',
    };
    return res.status(400).json({ error: msg[err.code] ?? 'Archivo inválido' });
  }
  // Errores al leer el cuerpo de la petición (JSON roto o demasiado grande).
  const bodyErr = err as { type?: string; status?: number };
  if (bodyErr?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Los datos enviados no tienen un formato válido' });
  if (bodyErr?.type === 'entity.too.large') return res.status(413).json({ error: 'Los datos enviados son demasiado grandes' });
  // Otros errores HTTP de Express (por ejemplo, una imagen local que ya no existe): se respeta su código 4xx.
  if (typeof bodyErr?.status === 'number' && bodyErr.status >= 400 && bodyErr.status < 500) {
    return res.status(bodyErr.status).json({ error: bodyErr.status === 404 ? 'Archivo no encontrado' : 'Petición inválida' });
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      const target = (err.meta?.target as string[] | string | undefined) ?? '';
      return res.status(409).json({ error: `Ya existe un registro con ese valor (${target})` });
    }
    if (err.code === 'P2025') return res.status(404).json({ error: 'Registro no encontrado' });
    if (err.code === 'P2003') {
      // Al borrar: algo lo usa. Al crear o editar: apunta a un registro que no existe.
      if (req.method === 'DELETE') return res.status(409).json({ error: 'El registro está en uso y no se puede eliminar' });
      return res.status(400).json({ error: 'Uno de los datos relacionados (marca, categoría, producto...) no existe' });
    }
  }
  console.error(err);
  res.status(500).json({ error: 'Error interno', ...(isProd ? {} : { debug: String(err) }) });
}

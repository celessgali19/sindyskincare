import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Role } from '@prisma/client';
import { env, isProd } from '../config/env';
import { prisma } from '../lib/prisma';
import { HttpError } from '../lib/http';

export const SESSION_COOKIE = 'ssc_session';
const SESSION_HOURS = 12;

export function issueSession(res: Response, userId: number) {
  const token = jwt.sign({ sub: userId }, env.JWT_SECRET, { expiresIn: `${SESSION_HOURS}h` });
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true, // JavaScript del navegador no puede leerla
    secure: isProd, // solo HTTPS en producción
    sameSite: 'strict', // no viaja en peticiones de otros sitios (CSRF)
    maxAge: SESSION_HOURS * 3600 * 1000,
    path: '/api',
  });
}

export function clearSession(res: Response) {
  res.clearCookie(SESSION_COOKIE, { path: '/api' });
}

/** Exige sesión válida y usuario activo. Revalida contra la BD en cada petición. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = req.cookies?.[SESSION_COOKIE];
    if (!token) throw new HttpError(401, 'Sesión requerida');
    let payload: jwt.JwtPayload;
    try {
      payload = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload;
    } catch {
      throw new HttpError(401, 'Sesión expirada');
    }
    const user = await prisma.user.findUnique({ where: { id: Number(payload.sub) } });
    if (!user || !user.active) throw new HttpError(401, 'Usuario inactivo');
    req.user = { id: user.id, role: user.role, name: user.name, email: user.email };
    next();
  } catch (e) {
    next(e);
  }
}

/**
 * Lee la sesión si existe, sin exigirla. Para rutas públicas que se comportan
 * distinto con usuarios del panel (vista previa durante el mantenimiento).
 */
export async function readSessionUser(req: Request) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return null;
  try {
    const payload = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload;
    const user = await prisma.user.findUnique({ where: { id: Number(payload.sub) }, select: { id: true, role: true, active: true } });
    return user?.active ? user : null;
  } catch {
    return null;
  }
}

export const requireRole =
  (...roles: Role[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) return next(new HttpError(403, 'No tienes permiso'));
    next();
  };

export const adminOnly = requireRole('ADMIN');

/**
 * Defensa adicional contra CSRF: las peticiones que modifican datos deben
 * traer la cabecera X-Requested-With, que un formulario de otro sitio no puede enviar.
 */
export function csrfGuard(req: Request, _res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('X-Requested-With') !== 'XMLHttpRequest') return next(new HttpError(403, 'Petición no permitida'));
  next();
}

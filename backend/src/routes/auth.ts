import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { ah, HttpError } from '../lib/http';
import { body } from '../middleware/validate';
import { clearSession, issueSession, requireAuth } from '../middleware/auth';
import { audit } from '../lib/audit';

const r = Router();
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
// Hash ficticio para que el tiempo de respuesta no revele si el correo existe.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 12);

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Demasiados intentos, espera unos minutos' } });

r.post(
  '/login',
  loginLimiter,
  ah(async (req, res) => {
    const { email, password } = body(req, z.object({ email: z.string().email().toLowerCase(), password: z.string().min(1).max(200) }));
    const user = await prisma.user.findUnique({ where: { email } });
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);

    if (!user || !user.active) throw new HttpError(401, 'Correo o contraseña incorrectos');
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new HttpError(423, 'Cuenta bloqueada temporalmente por intentos fallidos');
    }
    if (!ok) {
      const failed = user.failedLogins + 1;
      await prisma.user.update({
        where: { id: user.id },
        data: failed >= MAX_FAILED ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60000) } : { failedLogins: failed },
      });
      throw new HttpError(401, 'Correo o contraseña incorrectos');
    }
    await prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
    issueSession(res, user.id);
    req.user = { id: user.id, role: user.role, name: user.name, email: user.email };
    await audit(req, 'login', 'user', user.id);
    res.json({ user: req.user });
  }),
);

r.post('/logout', (req, res) => {
  clearSession(res);
  res.json({ ok: true });
});

r.get('/me', requireAuth, (req, res) => res.json({ user: req.user }));

export const passwordSchema = z
  .string()
  .min(10, 'Mínimo 10 caracteres')
  .max(200)
  .regex(/[A-Za-z]/, 'Debe tener letras')
  .regex(/[0-9]/, 'Debe tener números');

r.post(
  '/change-password',
  requireAuth,
  ah(async (req, res) => {
    const { current, next } = body(req, z.object({ current: z.string(), next: passwordSchema }));
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    if (!(await bcrypt.compare(current, user.passwordHash))) throw new HttpError(400, 'La contraseña actual no coincide');
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(next, 12) } });
    await audit(req, 'change-password', 'user', user.id);
    res.json({ ok: true });
  }),
);

export default r;

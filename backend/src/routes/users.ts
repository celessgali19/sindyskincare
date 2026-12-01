import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { ah, badRequest, idParam } from '../lib/http';
import { body } from '../middleware/validate';
import { adminOnly } from '../middleware/auth';
import { audit } from '../lib/audit';
import { passwordSchema } from './auth';

const r = Router();
r.use(adminOnly);

const select = { id: true, email: true, name: true, role: true, active: true, lastLoginAt: true, createdAt: true };

r.get('/', ah(async (_req, res) => res.json(await prisma.user.findMany({ select, orderBy: { name: 'asc' } }))));

r.post(
  '/',
  ah(async (req, res) => {
    const d = body(req, z.object({ email: z.string().email().toLowerCase(), name: z.string().trim().min(2).max(120), role: z.enum(['ADMIN', 'OPERATOR']), password: passwordSchema }));
    const user = await prisma.user.create({ data: { email: d.email, name: d.name, role: d.role, passwordHash: await bcrypt.hash(d.password, 12) }, select });
    await audit(req, 'create', 'user', user.id, { email: d.email, role: d.role });
    res.status(201).json(user);
  }),
);

r.patch(
  '/:id',
  ah(async (req, res) => {
    const id = idParam(req);
    const d = body(req, z.object({ name: z.string().trim().min(2).max(120).optional(), role: z.enum(['ADMIN', 'OPERATOR']).optional(), active: z.boolean().optional(), password: passwordSchema.optional() }));
    if (id === req.user!.id && (d.active === false || d.role === 'OPERATOR')) throw badRequest('No puedes desactivarte ni quitarte el rol de administrador');
    const { password, ...rest } = d;
    const user = await prisma.user.update({
      where: { id },
      data: { ...rest, ...(password ? { passwordHash: await bcrypt.hash(password, 12), failedLogins: 0, lockedUntil: null } : {}) },
      select,
    });
    await audit(req, 'update', 'user', id, { ...rest, passwordChanged: !!password });
    res.json(user);
  }),
);

export default r;

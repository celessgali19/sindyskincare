import type { Request } from 'express';
import { prisma } from './prisma';

export async function audit(req: Request, action: string, entity: string, entityId?: number | string, data?: unknown) {
  await prisma.auditLog.create({
    data: {
      userId: req.user?.id ?? null,
      action,
      entity,
      entityId: entityId != null ? String(entityId) : null,
      data: data !== undefined ? JSON.stringify(data).slice(0, 60000) : null,
      ip: req.ip ?? null,
    },
  });
}

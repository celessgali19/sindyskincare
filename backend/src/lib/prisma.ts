import { PrismaClient } from '@prisma/client';
import { applyDatabaseUrl } from '../config/database';

applyDatabaseUrl(); // arma DATABASE_URL con las variables DB_* antes de crear el cliente
export const prisma = new PrismaClient();

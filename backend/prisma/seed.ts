// Los datos iniciales viven en src/scripts/seed.ts para que se compilen a dist/ y se puedan
// correr en Heroku sin tsx. Este archivo se mantiene por compatibilidad: `tsx prisma/seed.ts`.
import '../src/scripts/seed';

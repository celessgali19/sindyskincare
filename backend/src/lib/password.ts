import { z } from 'zod';

/** Política de contraseñas del panel: mínimo 10 caracteres, con letras y números. */
export const passwordSchema = z
  .string()
  .min(10, 'Mínimo 10 caracteres')
  .max(200)
  .regex(/[A-Za-z]/, 'Debe tener letras')
  .regex(/[0-9]/, 'Debe tener números');

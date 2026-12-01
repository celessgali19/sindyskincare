// Se carga antes que la app: fuerza la base de pruebas y valores seguros.
import { testEnv } from './test-db';

Object.assign(process.env, testEnv());

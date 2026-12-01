// Prueba la configuración de imágenes en Google Cloud Storage: sube una imagen pequeña,
// comprueba que se pueda ver desde internet y la borra.  Uso: npm --prefix backend run storage:check (en Heroku: node backend/dist/scripts/check-storage.js)
import { env } from '../config/env';
import { bucket, objectKey, publicUrl } from '../services/storage';

// PNG de 1×1 píxel.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');

async function main() {
  if (env.STORAGE_DRIVER !== 'gcs') {
    console.log('STORAGE_DRIVER no es "gcs": las imágenes se guardan en la carpeta local backend/uploads. Nada que probar en GCP.');
    return;
  }
  const key = objectKey(env, `_prueba/${Date.now()}.png`);
  const url = publicUrl(env, key);
  console.log(`Bucket: ${env.GCS_BUCKET}${env.GCS_PREFIX ? `  ·  carpeta: ${env.GCS_PREFIX}` : ''}`);
  const file = bucket().file(key);
  try {
    await file.save(PNG, { contentType: 'image/png', resumable: false });
    console.log('✔ Subida correcta');
  } catch (e) {
    const err = e as { code?: number; message: string };
    console.error('✘ No se pudo subir:', err.message);
    if (err.code === 403) console.error('  La cuenta de servicio no tiene permiso. Dale el rol "Storage Object Admin" (Administrador de objetos de Storage) sobre el bucket.');
    if (err.code === 404) console.error('  El bucket no existe o el nombre en GCS_BUCKET está mal escrito.');
    if (/invalid_grant|invalid_client|account not found/i.test(err.message)) console.error('  Google rechazó la llave: revisa que GCS_CREDENTIALS sea la llave JSON vigente de la cuenta de servicio (no borrada ni desactivada).');
    process.exitCode = 1;
    return;
  }
  try {
    const r = await fetch(url, { method: 'HEAD' });
    if (r.ok) console.log(`✔ La imagen es pública: ${url}`);
    else {
      console.error(`✘ La imagen subió pero no se puede ver desde internet (HTTP ${r.status}): ${url}`);
      console.error('  En el bucket, pestaña Permisos, otorga a "allUsers" el rol "Storage Object Viewer" (Visualizador de objetos de Storage).');
      process.exitCode = 1;
    }
  } finally {
    await file.delete({ ignoreNotFound: true });
    console.log('✔ Imagen de prueba borrada');
  }
}

main().catch((e) => {
  console.error('✘', (e as Error).message);
  process.exitCode = 1;
});

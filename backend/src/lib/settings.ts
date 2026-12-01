import { prisma } from './prisma';

/** Valores por defecto de los parámetros administrables. */
export const DEFAULT_SETTINGS = {
  expiryAlertDays: 60,
  lowStockDefault: 3,
  hideExpiredLots: true,
  maxImagesPerProduct: 3,
  freeShippingFrom: 1000,
  shippingCost: 35,
  // Recoger en tienda: opción de entrega sin costo en el checkout.
  pickup: { enabled: true, address: '', hours: '', mapUrl: '' },
  // Tienda pública: productos por página en el catálogo.
  productsPerPage: 24,
  announcementBar: { visible: true, text: 'Envío gratis en compras desde Q1,000' },
  whatsapp: { visible: true, number: '', message: 'Hola, tengo una consulta' },
  bankAccounts: [] as { bank: string; accountName: string; accountNumber: string; accountType: string }[],
  storeName: 'SindySkinCare',
  // Página de mantenimiento: mientras está activa, la tienda pública muestra este aviso.
  // /admin y /api siguen funcionando; los usuarios del panel pueden ver la tienda normal.
  maintenance: {
    enabled: false,
    title: 'Estamos haciendo mejoras',
    message: 'Nuestra tienda está en mantenimiento por un momento. Vuelve pronto, ¡te esperamos!',
    imageUrl: null as string | null,
    returnAt: null as string | null, // fecha estimada de regreso (ISO), solo informativa
    autoDisable: false, // si es true, el modo se apaga solo al llegar a returnAt
    showContact: true, // mostrar WhatsApp y redes sociales en la página
    allowStaffPreview: true, // usuarios con sesión en el panel ven la tienda normal
  },
};
export type Settings = typeof DEFAULT_SETTINGS;
export type SettingKey = keyof Settings;

export async function getSettings(): Promise<Settings> {
  const rows = await prisma.setting.findMany();
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows) {
    if (r.key in DEFAULT_SETTINGS) {
      try {
        const v = JSON.parse(r.value);
        const d = DEFAULT_SETTINGS[r.key as SettingKey];
        // Objetos: completa con los campos por defecto que falten.
        out[r.key] = d && typeof d === 'object' && !Array.isArray(d) && v && typeof v === 'object' ? { ...d, ...v } : v;
      } catch {
        /* valor corrupto: se usa el por defecto */
      }
    }
  }
  return out as Settings;
}

export async function setSettings(patch: Partial<Settings>) {
  await prisma.$transaction(
    Object.entries(patch).map(([key, value]) =>
      prisma.setting.upsert({
        where: { key },
        create: { key, value: JSON.stringify(value) },
        update: { value: JSON.stringify(value) },
      }),
    ),
  );
}

export type Maintenance = Settings['maintenance'];

/** ¿Está activa la página de mantenimiento ahora? Considera el apagado automático. */
export function isMaintenanceActive(m: Maintenance, now = new Date()) {
  if (!m.enabled) return false;
  if (m.autoDisable && m.returnAt && new Date(m.returnAt) <= now) return false;
  return true;
}

export async function getMaintenance(): Promise<Maintenance> {
  const row = await prisma.setting.findUnique({ where: { key: 'maintenance' } });
  if (!row) return DEFAULT_SETTINGS.maintenance;
  try {
    return { ...DEFAULT_SETTINGS.maintenance, ...JSON.parse(row.value) };
  } catch {
    return DEFAULT_SETTINGS.maintenance;
  }
}

// Catálogo público: arma lo que ve la tienda a partir de productos, variantes,
// ofertas y stock. Nunca expone costos, lotes ni datos internos.
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { effectivePrice } from '../lib/pricing';
import { stockSummary } from './inventory';

type Db = Prisma.TransactionClient | typeof prisma;
import { getSettings } from '../lib/settings';

/** "Últimas unidades": se muestra con el stock mínimo general (Ajustes) o menos. */
async function lowStockLimit() {
  return (await getSettings()).lowStockDefault;
}

const now = () => new Date();

/**
 * Unidades disponibles por variante para vender. Un kit no tiene lotes propios:
 * su disponibilidad es la menor que permiten sus componentes.
 */
export async function availableByVariant(variantIds: number[], tx: Db = prisma) {
  const ids = [...new Set(variantIds)];
  const comps = await tx.kitComponent.findMany({ where: { kitVariantId: { in: ids } } });
  const all = [...new Set([...ids, ...comps.map((c) => c.componentVariantId)])];
  const stock = await stockSummary(all, tx);
  const out = new Map<number, number>();
  for (const id of ids) {
    const mine = comps.filter((c) => c.kitVariantId === id);
    if (mine.length) {
      out.set(id, Math.min(...mine.map((c) => Math.floor((stock.get(c.componentVariantId)?.available ?? 0) / c.quantity))));
    } else {
      out.set(id, stock.get(id)?.available ?? 0);
    }
  }
  return out;
}

/**
 * Presentación que se puede vender en la tienda: visible y, si es un kit, sin componentes ocultos
 * (presentación, producto o marca del componente ocultos ocultan también el kit).
 */
export const sellableVariant: Prisma.ProductVariantWhereInput = {
  visible: true,
  kitComponents: { none: { component: { OR: [{ visible: false }, { product: { visible: false } }, { product: { brand: { is: { visible: false } } } }] } } },
};

export const productInclude = {
  brand: { select: { id: true, name: true, slug: true } },
  images: { orderBy: { sortOrder: 'asc' }, select: { url: true, alt: true, variantId: true } },
  variants: { where: sellableVariant, orderBy: { sortOrder: 'asc' }, include: { offers: true } },
  categories: { include: { category: { select: { id: true, name: true, slug: true, kind: true, visible: true } } } },
} satisfies Prisma.ProductInclude;

type ProductRow = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

const num = (d: Prisma.Decimal) => Number(d.toFixed(2));

function variantView(v: ProductRow['variants'][number], available: number, lowAt: number) {
  const p = effectivePrice(v.price, v.offers, now());
  return {
    id: v.id,
    presentation: v.presentation,
    price: num(p.price),
    finalPrice: num(p.finalPrice),
    onSale: p.onSale,
    discountPercent: p.onSale ? Math.round((1 - Number(p.finalPrice) / Number(p.price)) * 100) : 0,
    inStock: available > 0,
    lowStock: available > 0 && available <= lowAt,
    maxQty: available,
  };
}

/** Tarjeta de producto para listados. */
export function cardView(p: ProductRow, avail: Map<number, number>, lowAt: number) {
  const variants = p.variants.map((v) => variantView(v, avail.get(v.id) ?? 0, lowAt));
  const prices = variants.map((v) => v.finalPrice);
  const cover = p.images.find((i) => !i.variantId) ?? p.images[0];
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    brand: p.brand,
    shortDescription: p.shortDescription,
    image: cover ? { url: cover.url, alt: cover.alt ?? p.name } : null,
    hoverImage: p.images[1] ? { url: p.images[1].url, alt: p.images[1].alt ?? p.name } : null,
    isKit: p.isKit,
    isNew: p.isNew,
    minPrice: prices.length ? Math.min(...prices) : 0,
    maxPrice: prices.length ? Math.max(...prices) : 0,
    onSale: variants.some((v) => v.onSale),
    inStock: variants.some((v) => v.inStock),
    // Para agregar directo desde la tarjeta cuando hay una sola presentación.
    variants,
    createdAt: p.createdAt,
  };
}
export type Card = ReturnType<typeof cardView>;

export async function toCards(rows: ProductRow[]) {
  const [avail, lowAt] = await Promise.all([availableByVariant(rows.flatMap((p) => p.variants.map((v) => v.id))), lowStockLimit()]);
  return rows.filter((p) => p.variants.length).map((p) => cardView(p, avail, lowAt));
}

/** Filtro base: producto y marca visibles, con al menos una presentación a la venta. */
export const visibleProduct: Prisma.ProductWhereInput = {
  visible: true,
  variants: { some: sellableVariant },
  OR: [{ brandId: null }, { brand: { visible: true } }],
};

export interface ListQuery {
  q?: string;
  category?: string;
  categories?: string[];
  brands?: string[];
  kits?: boolean;
  onSale?: boolean;
  isNew?: boolean;
  inStock?: boolean;
  minPrice?: number;
  maxPrice?: number;
  sort: 'recent' | 'price_asc' | 'price_desc' | 'name' | 'featured';
  page: number;
  pageSize?: number;
}

/**
 * Listado con filtros. El precio final depende de ofertas vigentes, así que el orden
 * por precio y el filtro de rango se hacen en memoria (el catálogo es de cientos de
 * productos, no de miles).
 */
export async function listProducts(q: ListQuery) {
  const and: Prisma.ProductWhereInput[] = [visibleProduct];
  if (q.q) {
    // Cada palabra debe aparecer en algún campo, en cualquier orden ("cerave limpiador" encuentra
    // "Limpiador Hidratante" de CeraVe). % y _ se escapan para buscarlos como texto, no como comodines.
    const words = q.q.trim().split(/\s+/).filter(Boolean).slice(0, 6).map((w) => w.replace(/[\\%_]/g, (c) => `\\${c}`));
    for (const term of words) {
      and.push({
        OR: [
          { name: { contains: term } },
          { shortDescription: { contains: term } },
          { keyIngredients: { contains: term } },
          { brand: { name: { contains: term } } },
          { variants: { some: { sku: { contains: term } } } },
        ],
      });
    }
  }
  const catSlugs = [...(q.categories ?? []), ...(q.category ? [q.category] : [])];
  if (catSlugs.length) {
    // Una categoría incluye sus subcategorías.
    const cats = await prisma.category.findMany({ where: { slug: { in: catSlugs }, visible: true }, select: { id: true, children: { select: { id: true } } } });
    const ids = cats.flatMap((c) => [c.id, ...c.children.map((x) => x.id)]);
    and.push({ categories: { some: { categoryId: { in: ids.length ? ids : [-1] } } } });
  }
  if (q.brands?.length) and.push({ brand: { slug: { in: q.brands } } });
  if (q.kits) and.push({ isKit: true });
  if (q.isNew) and.push({ isNew: true });

  const rows = await prisma.product.findMany({
    where: { AND: and },
    include: productInclude,
    orderBy: q.sort === 'name' ? { name: 'asc' } : q.sort === 'featured' ? [{ featured: 'desc' }, { createdAt: 'desc' }] : { createdAt: 'desc' },
  });
  let cards = await toCards(rows);

  // Rango de precios disponible antes de filtrar por precio (para el filtro lateral).
  const priceRange = cards.length ? { min: Math.floor(Math.min(...cards.map((c) => c.minPrice))), max: Math.ceil(Math.max(...cards.map((c) => c.maxPrice))) } : { min: 0, max: 0 };

  if (q.onSale) cards = cards.filter((c) => c.onSale);
  if (q.inStock) cards = cards.filter((c) => c.inStock);
  if (q.minPrice != null) cards = cards.filter((c) => c.maxPrice >= q.minPrice!);
  if (q.maxPrice != null) cards = cards.filter((c) => c.minPrice <= q.maxPrice!);
  if (q.sort === 'price_asc') cards.sort((a, b) => a.minPrice - b.minPrice);
  if (q.sort === 'price_desc') cards.sort((a, b) => b.minPrice - a.minPrice);
  // Los agotados van al final, sin importar el orden elegido.
  cards.sort((a, b) => Number(b.inStock) - Number(a.inStock));

  const pageSize = q.pageSize ?? (await getSettings()).productsPerPage;
  const total = cards.length;
  const start = (q.page - 1) * pageSize;
  return { items: cards.slice(start, start + pageSize), total, page: q.page, pageSize, priceRange };
}

/** Ficha completa de un producto. */
export async function productDetail(slug: string) {
  const p = await prisma.product.findFirst({
    where: { slug, ...visibleProduct },
    include: {
      ...productInclude,
      variants: {
        where: sellableVariant,
        orderBy: { sortOrder: 'asc' },
        include: {
          offers: true,
          kitComponents: { include: { component: { select: { presentation: true, product: { select: { name: true, slug: true, visible: true } } } } } },
        },
      },
      related: { orderBy: { sortOrder: 'asc' }, include: { related: { include: productInclude } } },
    },
  });
  if (!p) return null;
  const avail = await availableByVariant(p.variants.map((v) => v.id));
  const card = cardView(p, avail, await lowStockLimit());

  let relatedRows = p.related.map((r) => r.related).filter((r) => r.visible);
  if (relatedRows.length < 4) {
    // Completa con productos de las mismas categorías.
    const catIds = p.categories.map((c) => c.categoryId);
    const extra = await prisma.product.findMany({
      where: { AND: [visibleProduct, { id: { notIn: [p.id, ...relatedRows.map((r) => r.id)] } }, catIds.length ? { categories: { some: { categoryId: { in: catIds } } } } : {}] },
      include: productInclude,
      orderBy: [{ featured: 'desc' }, { createdAt: 'desc' }],
      take: 8 - relatedRows.length,
    });
    relatedRows = [...relatedRows, ...extra];
  }

  return {
    ...card,
    description: p.description,
    howToUse: p.howToUse,
    keyIngredients: p.keyIngredients,
    precautions: p.precautions,
    images: p.images.map((i) => ({ url: i.url, alt: i.alt ?? p.name, variantId: i.variantId })),
    categories: p.categories.filter((c) => c.category.visible).map((c) => c.category),
    kitContents: p.variants.map((v) => ({
      variantId: v.id,
      items: v.kitComponents.map((k) => ({ name: k.component.product.name, presentation: k.component.presentation, quantity: k.quantity, slug: k.component.product.visible ? k.component.product.slug : null })),
    })).filter((k) => k.items.length),
    related: (await toCards(relatedRows)).slice(0, 8),
  };
}

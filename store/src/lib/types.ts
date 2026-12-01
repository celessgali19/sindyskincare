// Tipos de lo que devuelve /api/public.
export interface Variant {
  id: number;
  presentation: string;
  price: number;
  finalPrice: number;
  onSale: boolean;
  discountPercent: number;
  inStock: boolean;
  lowStock: boolean;
  maxQty: number;
}
export interface Img { url: string; alt: string }
export interface Card {
  id: number;
  slug: string;
  name: string;
  brand: { id: number; name: string; slug: string } | null;
  shortDescription: string | null;
  image: Img | null;
  hoverImage: Img | null;
  isKit: boolean;
  isNew: boolean;
  minPrice: number;
  maxPrice: number;
  onSale: boolean;
  inStock: boolean;
  variants: Variant[];
}
export interface ProductDetail extends Card {
  description: string | null;
  howToUse: string | null;
  keyIngredients: string | null;
  precautions: string | null;
  images: (Img & { variantId: number | null })[];
  categories: { id: number; name: string; slug: string; kind: CategoryKind }[];
  kitContents: { variantId: number; items: { name: string; presentation: string; quantity: number; slug: string | null }[] }[];
  related: Card[];
}
export type CategoryKind = 'PRODUCT_TYPE' | 'SKIN_NEED' | 'KITS';
export interface Category { id: number; name: string; slug: string; kind: CategoryKind; parentId: number | null; imageUrl: string | null; featured: boolean; description: string | null }
export interface Brand { id: number; name: string; slug: string; origin: 'WESTERN' | 'KOREAN' | 'OTHER'; logoUrl: string | null; featured: boolean }
export interface MenuLink { label: string; url: string; isButton?: boolean; children?: MenuLink[] }
export interface BankAccount { bank: string; accountName: string; accountNumber: string; accountType: string }
export interface Store {
  storeName: string;
  announcementBar: { visible: boolean; text: string };
  whatsapp: { number: string; message: string } | null;
  bankAccounts: BankAccount[];
  shipping: { cost: number; freeFrom: number };
  pickup: { address: string; hours: string; mapUrl: string } | null;
  productsPerPage: number;
  menu: { header: MenuLink[]; footer: MenuLink[] };
  social: { network: string; url: string }[];
  pages: { slug: string; title: string }[];
  categories: Category[];
  brands: Brand[];
  coupons: { code: string; description: string | null; type: 'PERCENT' | 'FIXED_AMOUNT'; value: number; minSubtotal: number | null; endsAt: string | null }[];
}
export type Section =
  | { id: number; title: string; type: 'HERO_BANNERS'; banners: { id: number; title: string; imageUrl: string; mobileImageUrl: string | null; linkUrl: string | null }[] }
  | { id: number; title: string; type: 'CATEGORY_GRID'; categories: Pick<Category, 'id' | 'name' | 'slug' | 'imageUrl' | 'kind'>[] }
  | { id: number; title: string; type: 'BRAND_LOGOS'; brands: Pick<Brand, 'id' | 'name' | 'slug' | 'logoUrl'>[] }
  | { id: number; title: string; type: 'PRODUCT_CAROUSEL' | 'OFFERS'; products: Card[] }
  | { id: number; title: string; type: 'CUSTOM_HTML'; html: string };
export interface ProductList { items: Card[]; total: number; page: number; pageSize: number; priceRange: { min: number; max: number } }
export interface QuoteLine {
  variantId: number; available: boolean; quantity?: number; requested?: number; maxQty?: number; problem: string | null;
  productName?: string; slug?: string; brand?: string | null; presentation?: string; image?: string | null;
  price?: number; unitPrice?: number; onSale?: boolean; lineTotal?: number;
}
export interface Quote {
  lines: QuoteLine[]; subtotal: number; discount: number; coupon: { code: string; description: string | null } | null; couponError: string | null;
  shipping: number; freeShippingFrom: number; missingForFreeShipping: number; total: number;
}
export interface OrderResult {
  number: string; subtotal: number; discount: number; shipping: number; total: number; couponCode: string | null;
  items: { productName: string; presentation: string; quantity: number; unitPrice: number; lineTotal: number }[];
  whatsapp: string | null; bankAccounts: BankAccount[];
}
export interface Maintenance { active: boolean; preview?: boolean; title?: string; message?: string; imageUrl?: string | null; returnAt?: string | null; contact?: { whatsapp: { number: string; message: string } | null; social: { network: string; url: string }[] } | null }

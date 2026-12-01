// Carrito guardado en el navegador. Los precios que se muestran al pagar
// siempre los recalcula el servidor (/cart/quote); aquí solo se guarda qué y cuánto.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export interface CartItem {
  variantId: number;
  quantity: number;
  // Copia para mostrar al instante, antes de que responda el servidor.
  slug: string;
  name: string;
  presentation: string;
  image: string | null;
  price: number;
}
interface Added { item: CartItem; at: number }

interface CartCtx {
  items: CartItem[];
  count: number;
  add: (item: CartItem, max?: number) => void;
  setQty: (variantId: number, quantity: number) => void;
  remove: (variantId: number) => void;
  clear: () => void;
  coupon: string | null;
  setCoupon: (c: string | null) => void;
  lastAdded: Added | null;
  dismissAdded: () => void;
}

const KEY = 'ssc_cart_v1';
const Ctx = createContext<CartCtx | null>(null);

function load(): { items: CartItem[]; coupon: string | null } {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (raw && Array.isArray(raw.items)) return { items: raw.items.filter((i: CartItem) => i && i.variantId > 0 && i.quantity > 0), coupon: raw.coupon ?? null };
  } catch {
    /* almacenamiento no disponible */
  }
  return { items: [], coupon: null };
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(load);
  const [lastAdded, setLastAdded] = useState<Added | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* sin almacenamiento: el carrito vive solo en esta pestaña */
    }
  }, [state]);

  // Sincroniza entre pestañas.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => e.key === KEY && setState(load());
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const add = useCallback((item: CartItem, max = 99) => {
    setState((s) => {
      const existing = s.items.find((i) => i.variantId === item.variantId);
      const items = existing
        ? s.items.map((i) => (i.variantId === item.variantId ? { ...item, quantity: Math.min(max, i.quantity + item.quantity) } : i))
        : [...s.items, { ...item, quantity: Math.min(max, item.quantity) }];
      return { ...s, items };
    });
    setLastAdded({ item, at: Date.now() });
  }, []);
  const setQty = useCallback((variantId: number, quantity: number) => {
    setState((s) => ({ ...s, items: s.items.map((i) => (i.variantId === variantId ? { ...i, quantity: Math.max(1, Math.min(99, quantity)) } : i)) }));
  }, []);
  const remove = useCallback((variantId: number) => setState((s) => ({ ...s, items: s.items.filter((i) => i.variantId !== variantId) })), []);
  const clear = useCallback(() => setState({ items: [], coupon: null }), []);
  const setCoupon = useCallback((coupon: string | null) => setState((s) => ({ ...s, coupon })), []);

  const value = useMemo<CartCtx>(
    () => ({
      items: state.items,
      count: state.items.reduce((n, i) => n + i.quantity, 0),
      add, setQty, remove, clear,
      coupon: state.coupon, setCoupon,
      lastAdded, dismissAdded: () => setLastAdded(null),
    }),
    [state, add, setQty, remove, clear, setCoupon, lastAdded],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useCart fuera de CartProvider');
  return c;
}

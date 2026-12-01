import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from './api';
import type { Store } from './types';

/** Datos generales de la tienda (menú, marcas, categorías, WhatsApp...). */
export function useStore() {
  return useQuery({ queryKey: ['store'], queryFn: () => api.get<Store>('/store'), staleTime: 5 * 60_000 });
}

export function useTitle(title?: string | null) {
  useEffect(() => {
    document.title = title ? `${title} · SindySkinCare` : 'SindySkinCare · Cuidado de la piel';
  }, [title]);
}

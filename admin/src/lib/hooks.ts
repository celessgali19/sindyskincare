import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { api } from './api';

export const useApi = <T,>(path: string | null, opts: { enabled?: boolean } = {}) =>
  useQuery<T>({ queryKey: [path], queryFn: () => api.get<T>(path!), enabled: !!path && opts.enabled !== false });

export const ok = (message: string) => notifications.show({ color: 'green', message });
export const fail = (e: unknown) => notifications.show({ color: 'red', title: 'No se pudo completar', message: (e as Error).message });

/** Mutación que muestra el resultado y refresca las consultas indicadas. */
export function useAction<V>(fn: (v: V) => Promise<unknown>, { success, invalidate = [] }: { success?: string; invalidate?: string[] } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      if (success) ok(success);
      qc.invalidateQueries({ predicate: (q) => invalidate.some((p) => String(q.queryKey[0] ?? '').startsWith(p)) });
    },
    onError: fail,
  });
}

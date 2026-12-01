import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from './api';

export interface User { id: number; name: string; email: string; role: 'ADMIN' | 'OPERATOR' }
interface Ctx { user: User | null; loading: boolean; login: (e: string, p: string) => Promise<void>; logout: () => Promise<void>; isAdmin: boolean }

const AuthCtx = createContext<Ctx>(null!);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api.get<{ user: User }>('/auth/me').then((r) => setUser(r.user)).catch(() => setUser(null)).finally(() => setLoading(false));
    const onExpired = () => setUser(null);
    window.addEventListener('session-expired', onExpired);
    return () => window.removeEventListener('session-expired', onExpired);
  }, []);
  const login = async (email: string, password: string) => setUser((await api.post<{ user: User }>('/auth/login', { email, password })).user);
  const logout = async () => {
    await api.post('/auth/logout');
    setUser(null);
  };
  return <AuthCtx.Provider value={{ user, loading, login, logout, isAdmin: user?.role === 'ADMIN' }}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);

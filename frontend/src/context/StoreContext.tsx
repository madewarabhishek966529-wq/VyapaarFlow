import React, { createContext, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthUserProfile, StoreProfile } from '@vyapaarflow/shared';
import { api } from '../lib/api';

export interface ActiveStore extends StoreProfile {
  activeProductsCount?: number;
}

interface RegisterInput {
  name: string;
  email: string;
  password: string;
  shopName: string;
  mobile: string;
  city?: string;
  turnstileToken?: string;
}

interface StoreContextType {
  user: AuthUserProfile | null;
  store: ActiveStore | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  canManage: boolean;
  isOwner: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  refreshStore: () => Promise<void>;
  updateStore: (patch: Partial<StoreProfile>) => Promise<void>;
}

const StoreContext = createContext<StoreContextType | undefined>(undefined);

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUserProfile | null>(null);
  const [store, setStore] = useState<ActiveStore | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadSession = async () => {
    try {
      const res = await api.get<{
        success: boolean;
        data: { user: AuthUserProfile; store: ActiveStore | null };
      }>('/auth/me');
      setUser(res.data.user);
      setStore(res.data.store);
    } catch {
      setUser(null);
      setStore(null);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadSession();
    const onExpired = () => {
      setUser(null);
      setStore(null);
      queryClient.clear();
    };
    window.addEventListener('vf:session-expired', onExpired);
    return () => window.removeEventListener('vf:session-expired', onExpired);
  }, [queryClient]);

  const login = async (email: string, password: string) => {
    const res = await api.post<{
      success: boolean;
      data: { user: AuthUserProfile; store: ActiveStore | null };
    }>('/auth/login', { email, password }, { skipAuthRefresh: true });
    queryClient.clear();
    setUser(res.data.user);
    setStore(res.data.store);
  };

  const register = async (payload: RegisterInput) => {
    const res = await api.post<{
      success: boolean;
      data: { user: AuthUserProfile; store: ActiveStore | null };
    }>('/auth/register', payload, { skipAuthRefresh: true });
    queryClient.clear();
    setUser(res.data.user);
    setStore(res.data.store);
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout', {}, { skipAuthRefresh: true });
    } finally {
      setUser(null);
      setStore(null);
      queryClient.clear();
    }
  };

  const refreshStore = async () => {
    const res = await api.get<{ success: boolean; data: ActiveStore }>('/store');
    setStore(res.data);
  };

  const updateStore = async (patch: Partial<StoreProfile>) => {
    const res = await api.put<{ success: boolean; data: ActiveStore }>('/store', patch);
    setStore((prev) => ({ ...(prev || {}), ...res.data }));
  };

  const role = user?.role;

  return (
    <StoreContext.Provider
      value={{
        user,
        store,
        isAuthenticated: !!user,
        isLoading,
        canManage: role === 'OWNER' || role === 'MANAGER',
        isOwner: role === 'OWNER',
        login,
        register,
        logout,
        refreshStore,
        updateStore
      }}
    >
      {children}
    </StoreContext.Provider>
  );
};

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
}

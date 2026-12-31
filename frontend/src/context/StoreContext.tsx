import React, { createContext, useContext } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { StoreProfile } from '@vyapaarflow/shared';
import { api } from '../lib/api';

export interface ActiveStore extends StoreProfile {
  activeProductsCount?: number;
}

interface StoreContextType {
  store: ActiveStore | null;
  isLoading: boolean;
  refreshStore: () => Promise<void>;
  updateStore: (patch: Partial<StoreProfile>) => Promise<void>;
}

const StoreContext = createContext<StoreContextType | undefined>(undefined);

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['store-profile'],
    queryFn: async () => {
      const res = await api.get<{ success: boolean; data: ActiveStore }>('/store');
      return res.data;
    }
  });

  const refreshStore = async () => {
    await queryClient.invalidateQueries({ queryKey: ['store-profile'] });
  };

  const updateStore = async (patch: Partial<StoreProfile>) => {
    await api.put('/store', patch);
    await refreshStore();
  };

  return (
    <StoreContext.Provider
      value={{
        store: data || null,
        isLoading,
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

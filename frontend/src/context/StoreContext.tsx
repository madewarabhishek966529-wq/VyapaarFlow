import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthUserProfile, StoreProfile } from '@vyapaarflow/shared';
import { ApiError, api } from '../lib/api';
import { isSupabaseConfigured, supabase, syncSupabaseProfile } from '../lib/supabase';

const PENDING_SHOP_KEY = 'vf_pending_shop';

export interface ActiveStore extends StoreProfile {
  activeProductsCount?: number;
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  shopName: string;
  mobile: string;
  city?: string;
  turnstileToken?: string;
}

export interface OnboardingInput {
  name: string;
  shopName: string;
  mobile: string;
  city?: string;
}

interface RegisterResult {
  requiresEmailConfirmation: boolean;
}

interface StoreContextType {
  user: AuthUserProfile | null;
  store: ActiveStore | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  needsOnboarding: boolean;
  pendingEmail: string | null;
  connectionError: string | null;
  isSupabaseAuth: boolean;
  isPasswordRecovery: boolean;
  canManage: boolean;
  isOwner: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: RegisterInput) => Promise<RegisterResult>;
  completeOnboarding: (payload: OnboardingInput) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  retryConnection: () => Promise<void>;
  logout: () => Promise<void>;
  refreshStore: () => Promise<void>;
  updateStore: (patch: Partial<StoreProfile>) => Promise<void>;
}

const StoreContext = createContext<StoreContextType | undefined>(undefined);

function readPendingShop(expectedEmail?: string): OnboardingInput | null {
  try {
    const raw = localStorage.getItem(PENDING_SHOP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OnboardingInput & { email?: string };
    if (
      expectedEmail &&
      parsed.email &&
      parsed.email.toLowerCase() !== expectedEmail.toLowerCase()
    ) {
      return null;
    }
    if (parsed.name && parsed.shopName && parsed.mobile) {
      return {
        name: parsed.name,
        shopName: parsed.shopName,
        mobile: parsed.mobile,
        city: parsed.city || ''
      };
    }
    return null;
  } catch {
    return null;
  }
}

function clearPendingShop(): void {
  try {
    localStorage.removeItem(PENDING_SHOP_KEY);
  } catch {
    // ignore storage errors
  }
}

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUserProfile | null>(null);
  const [store, setStore] = useState<ActiveStore | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);

  const syncSeqRef = useRef(0);

  const resetAuthState = useCallback(() => {
    setUser(null);
    setStore(null);
    setNeedsOnboarding(false);
    setPendingEmail(null);
    setConnectionError(null);
    setIsPasswordRecovery(false);
    queryClient.clear();
  }, [queryClient]);

  const syncSupabaseSession = useCallback(async (throwOnNetworkError = false) => {
    const seq = ++syncSeqRef.current;
    if (!supabase) {
      setIsLoading(false);
      return;
    }

    try {
      // Verify active session claims via JWKS asymmetric verification
      const { data, error } = await supabase.auth.getClaims();
      if (seq !== syncSeqRef.current) return;

      const sub = data?.claims?.sub ? String(data.claims.sub) : '';
      const email = typeof data?.claims?.email === 'string' ? data.claims.email : '';

      if (error || !sub) {
        setUser(null);
        setStore(null);
        setNeedsOnboarding(false);
        setPendingEmail(null);
        setConnectionError(null);
        return;
      }

      try {
        const res = await api.get<{
          success: boolean;
          data: { user: AuthUserProfile; store: ActiveStore | null };
        }>('/auth/me');
        if (seq !== syncSeqRef.current) return;
        clearPendingShop();
        setConnectionError(null);
        setUser(res.data.user);
        setStore(res.data.store);
        setNeedsOnboarding(false);
        setPendingEmail(null);
      } catch (err) {
        if (seq !== syncSeqRef.current) return;
        if (err instanceof ApiError && err.status === 403 && err.code === 'SHOP_ONBOARDING_REQUIRED') {
          setConnectionError(null);
          const pending = readPendingShop(email);
          if (pending) {
            try {
              const onboardRes = await api.post<{
                success: boolean;
                data: { user: AuthUserProfile; store: ActiveStore | null };
              }>('/auth/supabase/onboard', pending, { skipAuthRefresh: true });
              if (seq !== syncSeqRef.current) return;
              clearPendingShop();
              void syncSupabaseProfile({
                id: sub,
                email,
                fullName: pending.name,
                shopName: pending.shopName,
                mobile: pending.mobile,
                city: pending.city
              });
              setUser(onboardRes.data.user);
              setStore(onboardRes.data.store);
              setNeedsOnboarding(false);
              setPendingEmail(null);
              return;
            } catch {
              // Fall through to manual onboarding screen
            }
          }
          setUser(null);
          setStore(null);
          setNeedsOnboarding(true);
          setPendingEmail(email || null);
          return;
        }

        const msg =
          err instanceof Error
            ? err.message
            : 'Cannot connect to VyapaarFlow shop server. Check your network and Shop Server URL.';
        setUser(null);
        setStore(null);
        setNeedsOnboarding(false);
        setPendingEmail(null);
        setConnectionError(msg);
        if (throwOnNetworkError) {
          throw new Error(msg);
        }
      }
    } finally {
      if (seq === syncSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  const loadLegacySession = useCallback(async () => {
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
  }, []);

  useEffect(() => {
    const onExpired = () => {
      resetAuthState();
    };
    window.addEventListener('vf:session-expired', onExpired);

    if (isSupabaseConfigured && supabase) {
      const {
        data: { subscription }
      } = supabase.auth.onAuthStateChange((event) => {
        if (event === 'PASSWORD_RECOVERY') {
          setIsPasswordRecovery(true);
          setIsLoading(false);
          return;
        }
        if (event === 'SIGNED_OUT') {
          syncSeqRef.current++;
          resetAuthState();
          setIsLoading(false);
          return;
        }
        if (event === 'TOKEN_REFRESHED') {
          return;
        }
        // Defer async auth calls outside the onAuthStateChange lock
        setTimeout(() => {
          void syncSupabaseSession();
        }, 0);
      });

      return () => {
        subscription.unsubscribe();
        window.removeEventListener('vf:session-expired', onExpired);
      };
    }

    void loadLegacySession();
    return () => window.removeEventListener('vf:session-expired', onExpired);
  }, [loadLegacySession, resetAuthState, syncSupabaseSession]);

  const login = async (email: string, password: string) => {
    setConnectionError(null);
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        throw new Error(error.message);
      }
      queryClient.clear();
      await syncSupabaseSession(true);
      return;
    }

    const res = await api.post<{
      success: boolean;
      data: { user: AuthUserProfile; store: ActiveStore | null };
    }>('/auth/login', { email, password }, { skipAuthRefresh: true });
    queryClient.clear();
    setUser(res.data.user);
    setStore(res.data.store);
  };

  const retryConnection = async () => {
    setConnectionError(null);
    if (isSupabaseConfigured && supabase) {
      await syncSupabaseSession(false);
    } else {
      await loadLegacySession();
    }
  };

  const register = async (payload: RegisterInput): Promise<RegisterResult> => {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.auth.signUp({
        email: payload.email,
        password: payload.password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
          ...(payload.turnstileToken ? { captchaToken: payload.turnstileToken } : {}),
          data: {
            full_name: payload.name,
            shop_name: payload.shopName,
            mobile: payload.mobile,
            city: payload.city || ''
          }
        }
      });

      if (error) {
        throw new Error(error.message);
      }

      if (data.session) {
        const onboardRes = await api.post<{
          success: boolean;
          data: { user: AuthUserProfile; store: ActiveStore | null };
        }>(
          '/auth/supabase/onboard',
          {
            name: payload.name,
            shopName: payload.shopName,
            mobile: payload.mobile,
            city: payload.city || ''
          },
          { skipAuthRefresh: true }
        );
        clearPendingShop();
        void syncSupabaseProfile({
          id: data.session.user.id,
          email: payload.email,
          fullName: payload.name,
          shopName: payload.shopName,
          mobile: payload.mobile,
          city: payload.city
        });
        queryClient.clear();
        setUser(onboardRes.data.user);
        setStore(onboardRes.data.store);
        setNeedsOnboarding(false);
        setPendingEmail(null);
        return { requiresEmailConfirmation: false };
      }

      // Email confirmation required — save shop details locally to auto-onboard upon callback
      try {
        localStorage.setItem(
          PENDING_SHOP_KEY,
          JSON.stringify({
            email: payload.email,
            name: payload.name,
            shopName: payload.shopName,
            mobile: payload.mobile,
            city: payload.city || ''
          })
        );
      } catch {
        // User can still complete onboarding screen after clicking confirmation link
      }
      return { requiresEmailConfirmation: true };
    }

    const res = await api.post<{
      success: boolean;
      data: { user: AuthUserProfile; store: ActiveStore | null };
    }>('/auth/register', payload, { skipAuthRefresh: true });
    queryClient.clear();
    setUser(res.data.user);
    setStore(res.data.store);
    return { requiresEmailConfirmation: false };
  };

  const completeOnboarding = async (payload: OnboardingInput) => {
    const res = await api.post<{
      success: boolean;
      data: { user: AuthUserProfile; store: ActiveStore | null };
    }>('/auth/supabase/onboard', payload, { skipAuthRefresh: true });

    if (supabase) {
      const { data } = await supabase.auth.getClaims();
      const sub = data?.claims?.sub ? String(data.claims.sub) : '';
      const email =
        typeof data?.claims?.email === 'string'
          ? data.claims.email
          : res.data.user.email || '';
      if (sub && email) {
        void syncSupabaseProfile({
          id: sub,
          email,
          fullName: payload.name,
          shopName: payload.shopName,
          mobile: payload.mobile,
          city: payload.city
        });
      }
    }

    clearPendingShop();
    queryClient.clear();
    setUser(res.data.user);
    setStore(res.data.store);
    setNeedsOnboarding(false);
    setPendingEmail(null);
  };

  const requestPasswordReset = async (email: string) => {
    if (!supabase) {
      throw new Error('Supabase Auth is not configured');
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`
    });
    if (error) {
      throw new Error(error.message);
    }
  };

  const updatePassword = async (newPassword: string) => {
    if (!supabase) {
      throw new Error('Supabase Auth is not configured');
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      throw new Error(error.message);
    }
    setIsPasswordRecovery(false);
    await syncSupabaseSession();
  };

  const logout = async () => {
    try {
      if (isSupabaseConfigured && supabase) {
        await supabase.auth.signOut();
      }
      await api.post('/auth/logout', {}, { skipAuthRefresh: true }).catch(() => {});
    } finally {
      clearPendingShop();
      resetAuthState();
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
        needsOnboarding,
        pendingEmail,
        connectionError,
        isSupabaseAuth: isSupabaseConfigured,
        isPasswordRecovery,
        canManage: role === 'OWNER' || role === 'MANAGER',
        isOwner: role === 'OWNER',
        login,
        register,
        completeOnboarding,
        requestPasswordReset,
        updatePassword,
        retryConnection,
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

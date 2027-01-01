import { isSupabaseConfigured, supabase } from './supabase';

const API_URL_STORAGE_KEY = 'vf_api_url';
const ENV_API_URL =
  (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_URL) || '';

export function isNativeMobileApp(): boolean {
  return Boolean(
    typeof window !== 'undefined' && (window as any).Capacitor?.isNativePlatform?.()
  );
}

export function getApiBaseUrl(): string {
  try {
    const custom = localStorage.getItem(API_URL_STORAGE_KEY)?.trim();
    if (custom) return custom.replace(/\/+$/, '');
  } catch {
    // ignore storage access issues
  }
  if (ENV_API_URL) return String(ENV_API_URL).replace(/\/+$/, '');
  // Android emulator maps 10.0.2.2 to host machine's localhost:5000
  if (isNativeMobileApp()) return 'http://10.0.2.2:5000/api';
  return '/api';
}

export function setCustomApiBaseUrl(url: string): void {
  const cleaned = url.trim().replace(/\/+$/, '');
  try {
    if (!cleaned) {
      localStorage.removeItem(API_URL_STORAGE_KEY);
    } else {
      localStorage.setItem(API_URL_STORAGE_KEY, cleaned);
    }
  } catch {
    // ignore storage errors
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

interface RequestOptions extends RequestInit {
  data?: unknown;
  skipAuthRefresh?: boolean;
}

const PUBLIC_AUTH_ENDPOINTS =
  /^\/auth\/(login|register|refresh|logout|forgot-password|reset-password|supabase\/onboard)$/;

let refreshPromise: Promise<boolean> | null = null;

async function getSupabaseAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token || null;
  } catch {
    return null;
  }
}

async function tryRefreshSession(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      if (isSupabaseConfigured && supabase) {
        try {
          const { data, error } = await supabase.auth.refreshSession();
          return !error && Boolean(data.session?.access_token);
        } catch {
          return false;
        }
      }
      return fetch(`${getApiBaseUrl()}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' }
      })
        .then((res) => res.ok)
        .catch(() => false);
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

async function buildAuthHeaders(extra?: HeadersInit, includeJson = true): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    ...(includeJson ? { 'Content-Type': 'application/json' } : {}),
    ...(extra as Record<string, string>)
  };

  if (!headers.Authorization && isSupabaseConfigured) {
    const accessToken = await getSupabaseAccessToken();
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
  }
  return headers;
}

export async function apiRequest<T = any>(
  endpoint: string,
  options: RequestOptions = {}
): Promise<T> {
  const { data: bodyData, skipAuthRefresh, ...fetchOpts } = options;
  const headers = await buildAuthHeaders(fetchOpts.headers, true);

  const config: RequestInit = {
    ...fetchOpts,
    credentials: 'include',
    headers
  };

  if (bodyData !== undefined) {
    config.body = JSON.stringify(bodyData);
  }

  let res = await fetch(`${getApiBaseUrl()}${endpoint}`, config);

  // Silent single-flight refresh on expired access token
  if (res.status === 401 && !skipAuthRefresh && !PUBLIC_AUTH_ENDPOINTS.test(endpoint)) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      const freshHeaders = await buildAuthHeaders(fetchOpts.headers, true);
      res = await fetch(`${getApiBaseUrl()}${endpoint}`, {
        ...config,
        headers: freshHeaders
      });
    } else if (endpoint !== '/auth/me') {
      window.dispatchEvent(new Event('vf:session-expired'));
    }
  }

  const body = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new ApiError(
      body?.message || body?.errors?.[0]?.message || 'Request failed',
      res.status,
      body?.code
    );
  }
  return body;
}

async function downloadCsv(endpoint: string, filename: string): Promise<void> {
  const baseUrl = getApiBaseUrl();
  let headers = await buildAuthHeaders(undefined, false);
  let res = await fetch(`${baseUrl}${endpoint}`, {
    method: 'GET',
    credentials: 'include',
    headers
  });

  if (res.status === 401) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      headers = await buildAuthHeaders(undefined, false);
      res = await fetch(`${baseUrl}${endpoint}`, {
        method: 'GET',
        credentials: 'include',
        headers
      });
    }
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(body?.message || 'Could not export CSV report', res.status, body?.code);
  }

  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}

export const api = {
  get: <T = any>(endpoint: string, options?: RequestOptions) =>
    apiRequest<T>(endpoint, { ...options, method: 'GET' }),
  post: <T = any>(endpoint: string, data?: unknown, options?: RequestOptions) =>
    apiRequest<T>(endpoint, { ...options, method: 'POST', data }),
  put: <T = any>(endpoint: string, data?: unknown, options?: RequestOptions) =>
    apiRequest<T>(endpoint, { ...options, method: 'PUT', data }),
  delete: <T = any>(endpoint: string, options?: RequestOptions) =>
    apiRequest<T>(endpoint, { ...options, method: 'DELETE' }),
  downloadCsv,
  csvUrl: (endpoint: string) => `${getApiBaseUrl()}${endpoint}`
};

export function reportClientError(error: unknown, context?: string): void {
  const message = error instanceof Error ? error.message : String(error);
  console.error('[VyapaarFlow]', context || 'Unhandled UI error', message);
  const dsn = (import.meta as any).env?.VITE_SENTRY_DSN;
  if (!dsn) return;
  try {
    const url = new URL(dsn);
    const projectId = url.pathname.replace(/^\//, '');
    const publicKey = url.username;
    if (!projectId || !publicKey) return;
    fetch(`${url.protocol}//${url.host}/api/${projectId}/store/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${publicKey}`
      },
      body: JSON.stringify({
        platform: 'javascript',
        level: 'error',
        message: `${context || 'UI'}: ${message}`
      })
    }).catch(() => {});
  } catch {
    // ignore monitoring failures
  }
}

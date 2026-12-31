const BASE_URL =
  (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_URL) || '/api';

interface RequestOptions extends RequestInit {
  data?: unknown;
  skipAuthRefresh?: boolean;
}

let refreshPromise: Promise<boolean> | null = null;

async function tryRefreshSession(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = fetch(`${BASE_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' }
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

export async function apiRequest<T = any>(
  endpoint: string,
  options: RequestOptions = {}
): Promise<T> {
  const { data: bodyData, skipAuthRefresh, ...fetchOpts } = options;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(fetchOpts.headers as Record<string, string>)
  };

  const config: RequestInit = {
    ...fetchOpts,
    credentials: 'include',
    headers
  };

  if (bodyData !== undefined) {
    config.body = JSON.stringify(bodyData);
  }

  let res = await fetch(`${BASE_URL}${endpoint}`, config);

  // Silent single-flight cookie refresh on expired access token
  if (res.status === 401 && !skipAuthRefresh && !endpoint.startsWith('/auth/')) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      res = await fetch(`${BASE_URL}${endpoint}`, config);
    } else {
      window.dispatchEvent(new Event('vf:session-expired'));
    }
  }

  const body = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(body?.message || body?.errors?.[0]?.message || 'Request failed');
  }
  return body;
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
  csvUrl: (endpoint: string) => `${BASE_URL}${endpoint}`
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

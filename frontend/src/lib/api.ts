const BASE_URL =
  (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_URL) || '/api';

interface RequestOptions extends RequestInit {
  data?: unknown;
}

export async function apiRequest<T = any>(
  endpoint: string,
  options: RequestOptions = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>)
  };

  const config: RequestInit = { ...options, headers };
  if (options.data !== undefined) {
    config.body = JSON.stringify(options.data);
  }

  const res = await fetch(`${BASE_URL}${endpoint}`, config);
  const body = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(body?.message || body?.errors?.[0]?.message || 'Request failed');
  }
  return body;
}

export const api = {
  get: <T = any>(endpoint: string) => apiRequest<T>(endpoint, { method: 'GET' }),
  post: <T = any>(endpoint: string, data?: unknown) =>
    apiRequest<T>(endpoint, { method: 'POST', data }),
  put: <T = any>(endpoint: string, data?: unknown) =>
    apiRequest<T>(endpoint, { method: 'PUT', data }),
  delete: <T = any>(endpoint: string) => apiRequest<T>(endpoint, { method: 'DELETE' }),
  csvUrl: (endpoint: string) => `${BASE_URL}${endpoint}`
};

import { auth } from './firebase.ts';

// Session token held ONLY in JS memory (never written to localStorage/sessionStorage)
let memorySessionToken: string | null = null;
let authMode: 'session' | 'firebase' | null = null;

export function setMemorySessionToken(token: string | null) {
  memorySessionToken = token;
  authMode = token ? 'session' : null;
}

export function setFirebaseAuthMode() {
  memorySessionToken = null;
  authMode = 'firebase';
}

export function clearAuthState() {
  memorySessionToken = null;
  authMode = null;
}

export function getAuthMode() {
  return authMode;
}

async function getBearerToken(): Promise<string | null> {
  if (memorySessionToken) {
    return memorySessionToken;
  }
  await auth.authStateReady();
  const fbUser = auth.currentUser;
  if (fbUser) {
    return fbUser.getIdToken();
  }
  return null;
}

export class ApiError extends Error {
  status: number;
  data: unknown;
  constructor(status: number, message: string, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function apiRequest<T = unknown>(
  url: string,
  options: RequestInit & { requireToken?: boolean } = {},
): Promise<T> {
  const { requireToken = true, ...fetchOpts } = options;
  const headers = new Headers(fetchOpts.headers);

  if (requireToken) {
    const token = await getBearerToken();
    if (!token) {
      throw new ApiError(401, 'لطفاً وارد حساب کاربری شوید.');
    }
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (typeof fetchOpts.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...fetchOpts, headers });
  const text = await res.text();
  let json: unknown = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { error: 'پاسخ نامعتبر از سرور دریافت شد.' };
  }

  if (!res.ok) {
    const msg =
      (json as { error?: string })?.error ||
      `خطا در ارتباط با سرور (${res.status})`;
    throw new ApiError(res.status, msg, json);
  }

  return json as T;
}

export function apiPost<T = unknown>(url: string, body: unknown, requireToken = true): Promise<T> {
  return apiRequest<T>(url, {
    method: 'POST',
    body: JSON.stringify(body),
    requireToken,
  });
}

export function apiPatch<T = unknown>(url: string, body: unknown): Promise<T> {
  return apiRequest<T>(url, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function apiDelete<T = unknown>(url: string, body?: unknown): Promise<T> {
  return apiRequest<T>(url, {
    method: 'DELETE',
    body: body ? JSON.stringify(body) : undefined,
  });
}

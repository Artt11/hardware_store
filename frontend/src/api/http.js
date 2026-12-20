// Thin fetch wrapper for the Suro/Lavna API (backend contract: backend/app/api/v1).
//
// - Same-origin only: Vite (dev) and nginx (prod) proxy /api to FastAPI, so the HttpOnly
//   session cookies are first-party and no token ever touches JavaScript.
// - Every unsafe request carries `X-Requested-With`: the API's CSRF guard rejects it otherwise.
// - Guests are identified by `X-Session-Token`: the API issues it on the first cart write
//   (response header) and we send it back on cart/checkout/login/register calls.
// - An expired access token makes the API answer 401; we rotate the session once
//   (single-flight) and retry the request. If rotation fails the session is over.

export const API_BASE = import.meta.env.VITE_API_BASE ?? '/api/v1';

const GUEST_TOKEN_KEY = 'lavna_guest_token';
const HAS_SESSION_KEY = 'lavna_has_session';
const REQUEST_TIMEOUT_MS = 15_000;
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
// A 401 from these is a real answer, not an expired session: never refresh-and-retry.
const NO_REFRESH_PATHS = new Set(['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout']);

const storage = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* private mode / quota: degrade to an in-page session */
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }
};

export const guestToken = {
  get: () => storage.get(GUEST_TOKEN_KEY),
  set: (token) => storage.set(GUEST_TOKEN_KEY, token),
  clear: () => storage.remove(GUEST_TOKEN_KEY)
};

// The auth cookies are HttpOnly, so JS cannot see them. This flag only records "this browser
// signed in before" so a plain guest never makes a pointless /auth/me or /auth/refresh call.
export const sessionHint = {
  get: () => storage.get(HAS_SESSION_KEY) === '1',
  set: () => storage.set(HAS_SESSION_KEY, '1'),
  clear: () => storage.remove(HAS_SESSION_KEY)
};

export class ApiError extends Error {
  constructor(status, detail, { requestId = null, retryAfter = null } = {}) {
    super(ApiError.describe(status, detail));
    this.name = 'ApiError';
    this.status = status; // 0 = network failure or timeout
    this.detail = detail; // string | validation array | { message, ... } | null
    this.requestId = requestId;
    this.retryAfter = retryAfter;
  }

  static describe(status, detail) {
    if (typeof detail === 'string') return detail;
    if (detail && typeof detail === 'object' && !Array.isArray(detail) && detail.message) {
      return String(detail.message);
    }
    if (Array.isArray(detail) && detail.length) {
      return detail.map((d) => d?.msg).filter(Boolean).join('; ') || `Request failed (${status})`;
    }
    return status === 0 ? 'Network error' : `Request failed (${status})`;
  }

  get isNetwork() {
    return this.status === 0;
  }
}

let sessionExpiredHandler = () => {};
export const onSessionExpired = (handler) => {
  sessionExpiredHandler = handler;
};

const buildUrl = (path, query) => {
  const url = `${API_BASE}${path}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) value.forEach((v) => params.append(key, String(v)));
    else params.append(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
};

const parseBody = async (response) => {
  if (response.status === 204) return null;
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

async function send(path, { method, body, query, signal, guest }) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (UNSAFE_METHODS.has(method)) headers['X-Requested-With'] = 'XMLHttpRequest';
  if (guest) {
    const token = guestToken.get();
    if (token) headers['X-Session-Token'] = token;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), REQUEST_TIMEOUT_MS);
  const onAbort = () => controller.abort(signal.reason);
  if (signal) {
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }

  let response;
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      signal: controller.signal
    });
  } catch (error) {
    // A caller-initiated abort is not an error to report: let it propagate untouched.
    if (signal?.aborted) throw error;
    throw new ApiError(0, null);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }

  const newToken = response.headers.get('X-Session-Token');
  if (newToken) guestToken.set(newToken);

  const data = await parseBody(response);
  if (response.ok) return data;

  throw new ApiError(response.status, data?.detail ?? null, {
    requestId: response.headers.get('X-Request-ID') ?? data?.request_id ?? null,
    retryAfter: Number(response.headers.get('Retry-After')) || null
  });
}

let refreshing = null;
export function refreshSession() {
  // Single-flight: parallel 401s share one rotation (refresh tokens are one-time use).
  if (!refreshing) {
    refreshing = send('/auth/refresh', { method: 'POST' })
      .then((user) => {
        sessionHint.set();
        return user;
      })
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

export async function request(path, options = {}) {
  const opts = { method: 'GET', ...options };
  try {
    return await send(path, opts);
  } catch (error) {
    const canRefresh =
      error instanceof ApiError &&
      error.status === 401 &&
      !NO_REFRESH_PATHS.has(path) &&
      sessionHint.get();
    if (!canRefresh) throw error;

    try {
      await refreshSession();
    } catch (refreshError) {
      // Only a definitive "session is gone" ends the session. A network blip must not log
      // the customer out: surface the failure and let them retry.
      if (refreshError instanceof ApiError && refreshError.status === 401) {
        sessionHint.clear();
        sessionExpiredHandler();
        throw error;
      }
      throw refreshError;
    }
    return send(path, opts);
  }
}

export const api = {
  get: (path, options) => request(path, { ...options, method: 'GET' }),
  post: (path, body, options) => request(path, { ...options, method: 'POST', body }),
  put: (path, body, options) => request(path, { ...options, method: 'PUT', body }),
  delete: (path, options) => request(path, { ...options, method: 'DELETE' })
};

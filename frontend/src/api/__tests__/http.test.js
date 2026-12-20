import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, guestToken, onSessionExpired, sessionHint } from '../http.js';

const json = (status, body, headers = {}) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers });

let fetchMock;
beforeEach(() => {
  localStorage.clear();
  onSessionExpired(() => {});
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

const headersOf = (call) => fetchMock.mock.calls[call][1].headers;

describe('http client', () => {
  it('sends the CSRF header on unsafe methods only', async () => {
    fetchMock.mockImplementation(async () => json(200, {}));
    await api.get('/products');
    await api.post('/cart/items', { product_id: 'x' });
    expect(headersOf(0)['X-Requested-With']).toBeUndefined();
    expect(headersOf(1)['X-Requested-With']).toBe('XMLHttpRequest');
  });

  it('stores the guest token from the response and replays it only for guest calls', async () => {
    fetchMock.mockResolvedValueOnce(json(200, {}, { 'X-Session-Token': 'tok-1' }));
    await api.post('/cart/items', {}, { guest: true });
    expect(guestToken.get()).toBe('tok-1');
    fetchMock.mockImplementation(async () => json(200, {}));
    await api.get('/cart', { guest: true });
    await api.get('/products');
    expect(headersOf(1)['X-Session-Token']).toBe('tok-1');
    expect(headersOf(2)['X-Session-Token']).toBeUndefined();
  });

  it('builds query strings and skips empty values', async () => {
    fetchMock.mockImplementation(async () => json(200, {}));
    await api.get('/products', { query: { q: 'ab', page: 2, category: '', min: undefined } });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/products?q=ab&page=2');
  });

  it('turns API failures into ApiError with the server detail', async () => {
    fetchMock.mockImplementation(async () => json(409, { detail: { message: 'Not enough stock', shortages: {} } }));
    await expect(api.post('/checkout', {})).rejects.toMatchObject({ status: 409, message: 'Not enough stock' });
  });

  it('reports network failures as status 0', async () => {
    fetchMock.mockRejectedValue(new TypeError('failed'));
    const error = await api.get('/products').catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.isNetwork).toBe(true);
  });

  it('refreshes once and retries when the access token expired', async () => {
    sessionHint.set();
    fetchMock
      .mockResolvedValueOnce(json(401, { detail: 'expired' }))
      .mockResolvedValueOnce(json(200, { id: 'u1' })) // /auth/refresh
      .mockResolvedValueOnce(json(200, { ok: true })); // retry
    await expect(api.get('/auth/me')).resolves.toEqual({ ok: true });
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      '/api/v1/auth/me',
      '/api/v1/auth/refresh',
      '/api/v1/auth/me'
    ]);
  });

  it('shares one refresh between parallel 401s (refresh tokens are single-use)', async () => {
    sessionHint.set();
    let refreshCalls = 0;
    const seen = new Set();
    fetchMock.mockImplementation(async (url) => {
      if (url.endsWith('/auth/refresh')) {
        refreshCalls += 1;
        return json(200, {});
      }
      if (!seen.has(url)) {
        seen.add(url);
        return json(401, { detail: 'expired' });
      }
      return json(200, { ok: true });
    });
    await Promise.all([api.get('/cart'), api.get('/wishlist'), api.get('/orders')]);
    expect(refreshCalls).toBe(1);
  });

  it('does not try to refresh for guests or for login failures', async () => {
    fetchMock.mockImplementation(async () => json(401, { detail: 'Invalid credentials' }));
    await expect(api.get('/wishlist')).rejects.toMatchObject({ status: 401 });
    sessionHint.set();
    await expect(api.post('/auth/login', {})).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('ends the session only when the refresh itself is rejected', async () => {
    sessionHint.set();
    const expired = vi.fn();
    onSessionExpired(expired);
    fetchMock.mockImplementation(async () => json(401, { detail: 'nope' }));
    await expect(api.get('/auth/me')).rejects.toMatchObject({ status: 401 });
    expect(expired).toHaveBeenCalledOnce();
    expect(sessionHint.get()).toBe(false);
  });

  it('keeps the session on a network failure during refresh', async () => {
    sessionHint.set();
    const expired = vi.fn();
    onSessionExpired(expired);
    fetchMock.mockResolvedValueOnce(json(401, {})).mockRejectedValueOnce(new TypeError('offline'));
    await expect(api.get('/auth/me')).rejects.toMatchObject({ status: 0 });
    expect(expired).not.toHaveBeenCalled();
    expect(sessionHint.get()).toBe(true);
  });
});

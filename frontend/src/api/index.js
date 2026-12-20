// One function per backend endpoint. Components never build URLs themselves.
import { api } from './http.js';

export const catalogApi = {
  products: (params, options) => api.get('/products', { ...options, query: params }),
  categories: (options) => api.get('/categories', options)
};

export const authApi = {
  me: () => api.get('/auth/me'),
  login: (email, password) => api.post('/auth/login', { email, password }, { guest: true }),
  register: (payload) => api.post('/auth/register', payload, { guest: true }),
  logout: () => api.post('/auth/logout'),
  forgotPassword: (email) => api.post('/auth/password/forgot', { email }),
  resetPassword: (token, password) => api.post('/auth/password/reset', { token, password }),
  verifyEmail: (token) => api.post('/auth/email/verify', { token }),
  resendVerification: () => api.post('/auth/email/verify/resend')
};

export const cartApi = {
  get: () => api.get('/cart', { guest: true }),
  setItem: (productId, quantity) => api.put(`/cart/items/${productId}`, { quantity }, { guest: true }),
  removeItem: (productId) => api.delete(`/cart/items/${productId}`, { guest: true }),
  clear: () => api.delete('/cart', { guest: true })
};

export const wishlistApi = {
  get: () => api.get('/wishlist'),
  add: (productId) => api.post('/wishlist', { product_id: productId }),
  remove: (productId) => api.delete(`/wishlist/${productId}`),
  sync: (productIds) => api.post('/wishlist/sync', { product_ids: productIds })
};

export const checkoutApi = {
  options: () => api.get('/checkout/options'),
  placeOrder: (payload) => api.post('/checkout', payload, { guest: true })
};

export const ordersApi = {
  list: (page = 1) => api.get('/orders', { query: { page } }),
  get: (number) => api.get(`/orders/${encodeURIComponent(number)}`),
  cancel: (number, reason) => api.post(`/orders/${encodeURIComponent(number)}/cancel`, reason ? { reason } : undefined)
};

export { ApiError, guestToken, sessionHint, onSessionExpired, refreshSession } from './http.js';

// The mock storefront kept accounts (with plain-text passwords!), carts and wishlists in
// localStorage. They are meaningless now that the API owns that data: purge them once.
const LEGACY_KEYS = ['lavna_users', 'lavna_current_user'];
const LEGACY_PREFIXES = ['lavna_cart_', 'lavna_wishlist_'];

export function purgeLegacyStorage() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (LEGACY_KEYS.includes(key) || LEGACY_PREFIXES.some((p) => key.startsWith(p) && key !== 'lavna_wishlist_v2')) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    /* storage unavailable */
  }
}

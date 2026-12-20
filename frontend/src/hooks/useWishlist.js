import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { wishlistApi } from '../api/index.js';
import { isUuid, mapProduct } from '../api/mappers.js';

const GUEST_KEY = 'lavna_wishlist_v2';

const readGuest = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(GUEST_KEY) ?? '[]');
    // Entries saved by the old mock storefront have numeric ids: drop them.
    return Array.isArray(parsed) ? parsed.filter((e) => isUuid(e?.id) && typeof e.name === 'string') : [];
  } catch {
    return [];
  }
};
const writeGuest = (items) => {
  try {
    if (items.length) localStorage.setItem(GUEST_KEY, JSON.stringify(items));
    else localStorage.removeItem(GUEST_KEY);
  } catch {
    /* ignore quota/private-mode errors */
  }
};
const rawId = (raw) => raw.id ?? raw.product_id;

/** Guests keep a local list; customers use the server list, and the local one is merged on sign-in. */
export function useWishlist({ user, lang, onError }) {
  const userId = user?.id ?? null;
  const [items, setItems] = useState(() => (userId ? [] : readGuest()));
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  });

  useEffect(() => {
    if (!userId) {
      setItems(readGuest());
      return undefined;
    }
    let alive = true;
    const guestIds = readGuest().map((e) => e.id);
    (guestIds.length ? wishlistApi.sync(guestIds) : wishlistApi.get())
      .then((res) => {
        if (!alive) return;
        writeGuest([]);
        setItems(res.items);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [userId]);

  const wishlist = useMemo(() => items.map((raw) => mapProduct(raw, lang)), [items, lang]);

  const toggle = useCallback(
    async (product) => {
      const present = items.some((raw) => rawId(raw) === product.id);

      if (!userId) {
        const next = present
          ? items.filter((raw) => rawId(raw) !== product.id)
          : [...items, { ...product.raw, id: product.id }];
        writeGuest(next);
        setItems(next);
        return !present;
      }

      const before = items;
      setItems(present ? items.filter((raw) => rawId(raw) !== product.id) : [...items, { ...product.raw, id: product.id }]);
      try {
        if (present) await wishlistApi.remove(product.id);
        else setItems((await wishlistApi.add(product.id)).items);
      } catch (error) {
        setItems(before);
        onErrorRef.current?.(error);
        return null; // failed: the list is back as it was and the error has been reported
      }
      return !present;
    },
    [items, userId]
  );

  return { wishlist, toggle };
}

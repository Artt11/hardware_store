import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cartApi, guestToken } from '../api/index.js';
import { EMPTY_CART, mapCart } from '../api/mappers.js';

const lineFrom = (product, quantity, existing) => {
  const unit = existing ? Number(existing.unit_price) : product.price;
  return {
    ...(existing ?? {
      product_id: product.id,
      sku: product.sku,
      slug: product.slug,
      name: product.raw?.name ?? product.name,
      name_ru: product.raw?.name_ru ?? null,
      name_en: product.raw?.name_en ?? null,
      unit_of_measure: product.unit,
      image_url: product.raw?.image_url ?? null,
      unit_price: String(product.price),
      pricing_tier: product.pricingTier,
      available_quantity: product.available ?? quantity,
      is_available: product.inStock
    }),
    quantity,
    line_total: String(unit * quantity)
  };
};

// Optimistic preview only; the server's CartView replaces it as soon as it answers.
const preview = (view, product, quantity) => {
  const items = [...view.items];
  const index = items.findIndex((i) => i.product_id === product.id);
  if (quantity <= 0) {
    if (index >= 0) items.splice(index, 1);
  } else if (index >= 0) {
    items[index] = lineFrom(product, quantity, items[index]);
  } else {
    items.push(lineFrom(product, quantity));
  }
  const subtotal = items.reduce((sum, i) => sum + Number(i.line_total), 0);
  return {
    ...view,
    items,
    item_count: items.reduce((sum, i) => sum + i.quantity, 0),
    subtotal: String(subtotal)
  };
};

/**
 * Server-side cart for guests (X-Session-Token) and customers alike.
 * Writes are optimistic, serialized per product (so quantities never race) and reconciled
 * with the server's answer once nothing else is in flight.
 */
export function useCart({ user, lang, onError }) {
  const [view, setView] = useState(EMPTY_CART);
  const userId = user?.id ?? null;
  const inflight = useRef(0);
  const queues = useRef(new Map());
  const epoch = useRef(0); // bumps when the identity changes: late answers for the old one are dropped
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  });

  const load = useCallback(async () => {
    const mine = epoch.current;
    if (!userId && !guestToken.get()) {
      setView(EMPTY_CART);
      return;
    }
    try {
      const fresh = await cartApi.get();
      if (mine === epoch.current && inflight.current === 0) setView(fresh);
    } catch {
      /* keep what is on screen; the next action retries */
    }
  }, [userId]);

  useEffect(() => {
    epoch.current += 1;
    queues.current.clear();
    inflight.current = 0;
    load();
  }, [load]);

  const cart = useMemo(() => mapCart(view, lang), [view, lang]);

  const setQuantity = useCallback(
    (product, quantity) => {
      const mine = epoch.current;
      setView((prev) => preview(prev, product, quantity));
      inflight.current += 1;

      const previous = queues.current.get(product.id) ?? Promise.resolve();
      const settled = previous
        .then(() => (quantity > 0 ? cartApi.setItem(product.id, quantity) : cartApi.removeItem(product.id)))
        .then(
          (fresh) => ({ fresh }),
          (error) => ({ error })
        );
      queues.current.set(product.id, settled);

      return settled.then(({ fresh, error }) => {
        if (mine !== epoch.current) return;
        inflight.current -= 1;
        if (error) {
          onErrorRef.current?.(error);
          if (inflight.current === 0) load();
        } else if (inflight.current === 0) {
          setView(fresh);
        }
      });
    },
    [load]
  );

  const add = useCallback(
    (product) => {
      const current = cart.items.find((i) => i.id === product.id)?.qty ?? 0;
      if (product.inStock === false) {
        onErrorRef.current?.({ code: 'out_of_stock' });
        return false;
      }
      if (product.available != null && current + 1 > product.available) {
        onErrorRef.current?.({ code: 'stock', available: product.available });
        return false;
      }
      setQuantity(product, current + 1);
      return true;
    },
    [cart.items, setQuantity]
  );

  const decrease = useCallback(
    (productId) => {
      const item = cart.items.find((i) => i.id === productId);
      if (item) setQuantity(item, item.qty - 1);
    },
    [cart.items, setQuantity]
  );

  const remove = useCallback(
    (productId) => {
      const item = cart.items.find((i) => i.id === productId);
      if (item) setQuantity(item, 0);
    },
    [cart.items, setQuantity]
  );

  return { cart, add, decrease, remove, reload: load };
}

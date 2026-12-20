import { useCallback, useEffect, useMemo, useState } from 'react';
import { catalogApi } from '../api/index.js';
import { mapCategory, mapProduct } from '../api/mappers.js';

export const PAGE_SIZE = 24;
const SORTS = { 'price-asc': 'price_asc', 'price-desc': 'price_desc', 'name-asc': 'name' };

function useDebounced(value, delay) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

const positive = (value) => {
  const n = Number(value);
  return value !== '' && Number.isFinite(n) && n > 0 ? n : undefined;
};

/** Server-side search, filters, sorting and pagination. `identity` refetches on sign-in/out (B2B prices). */
export function useCatalog({ query, category, minPrice, maxPrice, sortBy, lang, identity }) {
  const q = useDebounced(query.trim(), 300);
  const [state, setState] = useState({ key: null, raw: [], page: 0, totalPages: 0, total: 0, failed: false, loadingMore: false });

  const params = useMemo(
    () => ({
      q: q || undefined,
      category: category || undefined,
      min_price: positive(minPrice),
      max_price: positive(maxPrice),
      sort: SORTS[sortBy] ?? (q ? 'relevance' : 'featured'),
      lang,
      page_size: PAGE_SIZE
    }),
    [q, category, minPrice, maxPrice, sortBy, lang]
  );
  // Results belong to the request that produced them; anything else is "still loading".
  const requestKey = useMemo(() => JSON.stringify([params, identity]), [params, identity]);

  useEffect(() => {
    const controller = new AbortController();
    catalogApi
      .products({ ...params, page: 1 }, { signal: controller.signal })
      .then((res) =>
        setState({
          key: requestKey,
          raw: res.items,
          page: res.pagination.page,
          totalPages: res.pagination.total_pages,
          total: res.pagination.total_items,
          failed: false,
          loadingMore: false
        })
      )
      .catch(() => {
        if (controller.signal.aborted) return;
        setState({ key: requestKey, raw: [], page: 0, totalPages: 0, total: 0, failed: true, loadingMore: false });
      });
    return () => controller.abort();
  }, [params, requestKey]);

  const settled = state.key === requestKey;

  // Numbered pagination: fetch page `n` and replace the list (the filters stay the same).
  const goToPage = useCallback(
    async (n) => {
      if (!settled || state.loadingMore || n < 1 || n > state.totalPages || n === state.page) return;
      const key = requestKey;
      setState((s) => ({ ...s, loadingMore: true }));
      try {
        const res = await catalogApi.products({ ...params, page: n });
        setState((s) =>
          s.key !== key // the filters changed meanwhile: drop this page
            ? s
            : {
                ...s,
                raw: res.items,
                page: res.pagination.page,
                totalPages: res.pagination.total_pages,
                loadingMore: false
              }
        );
      } catch {
        setState((s) => (s.key === key ? { ...s, loadingMore: false } : s));
      }
    },
    [settled, state.loadingMore, state.page, state.totalPages, requestKey, params]
  );

  const items = useMemo(() => state.raw.map((p) => mapProduct(p, lang)), [state.raw, lang]);

  return {
    items,
    total: state.total,
    loading: !settled,
    error: settled && state.failed,
    page: state.page,
    totalPages: state.totalPages,
    loadingMore: state.loadingMore,
    goToPage
  };
}

export function useCategories(lang) {
  const [raw, setRaw] = useState([]);
  useEffect(() => {
    let alive = true;
    catalogApi
      .categories()
      .then((res) => alive && setRaw(res))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return useMemo(() => raw.map((c) => mapCategory(c, lang)), [raw, lang]);
}

/** First products of a category, shown in the catalog drawer while the pointer rests on it. */
export function useCategoryPreview(slug, enabled, lang, limit = 8) {
  const [raw, setRaw] = useState([]);
  useEffect(() => {
    if (!enabled || !slug || slug === 'all') return undefined;
    const controller = new AbortController();
    catalogApi
      .products({ category: slug, sort: 'featured', lang, page_size: limit }, { signal: controller.signal })
      .then((res) => setRaw(res.items))
      .catch(() => {});
    return () => controller.abort();
  }, [slug, enabled, lang, limit]);
  return useMemo(() => (slug && slug !== 'all' ? raw.map((p) => mapProduct(p, lang)) : []), [raw, slug, lang]);
}

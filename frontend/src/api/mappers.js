// Backend payloads -> the shapes the storefront UI renders.
// Money arrives as decimal strings ("4500.00"). We only ever *display* converted numbers;
// totals shown to the customer come from the server (cart view / order), never from sums here.

const PLACEHOLDER_IMAGE =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#f1f3f2"/>' +
      '<path d="M30 78l18-22 14 16 10-12 18 18z" fill="#cfd6d2"/><circle cx="46" cy="42" r="8" fill="#cfd6d2"/></svg>'
  );

export const toNumber = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const localizedName = (raw, lang) =>
  (lang === 'en' && raw.name_en) || (lang === 'ru' && raw.name_ru) || raw.name;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value) => typeof value === 'string' && UUID_RE.test(value);

// Accepts ProductSummary/ProductDetail (`id`), wishlist items and cart items (`product_id`).
export function mapProduct(raw, lang = 'hy') {
  const id = raw.id ?? raw.product_id;
  const price = toNumber(raw.price ?? raw.unit_price);
  return {
    id,
    sku: raw.sku,
    slug: raw.slug,
    name: localizedName(raw, lang),
    price,
    retailPrice: toNumber(raw.retail_price ?? price),
    comparePrice: raw.compare_at_price == null ? null : toNumber(raw.compare_at_price),
    pricingTier: raw.pricing_tier ?? 'retail',
    unit: raw.unit_of_measure ?? '',
    image: raw.image_url || PLACEHOLDER_IMAGE,
    inStock: raw.in_stock ?? raw.is_available ?? true,
    available: raw.available_quantity ?? null,
    categoryName: raw.category?.name ?? '',
    categorySlug: raw.category?.slug ?? '',
    description: raw.description ?? '',
    specifications: raw.specifications ?? {},
    raw
  };
}

export function mapCart(view, lang = 'hy') {
  const items = (view?.items ?? []).map((item) => ({
    ...mapProduct(item, lang),
    qty: item.quantity,
    lineTotal: toNumber(item.line_total),
    inStock: item.is_available
  }));
  return {
    items,
    count: view?.item_count ?? items.reduce((sum, i) => sum + i.qty, 0),
    subtotal: toNumber(view?.subtotal),
    shipping: toNumber(view?.shipping_estimate),
    freeShippingThreshold: toNumber(view?.free_shipping_threshold),
    amountToFreeShipping: toNumber(view?.amount_to_free_shipping)
  };
}

export const EMPTY_CART = { items: [], item_count: 0, subtotal: '0', shipping_estimate: '0' };

export function mapUser(raw) {
  const name =
    [raw.first_name, raw.last_name].filter(Boolean).join(' ') ||
    raw.contact_person ||
    raw.company_name ||
    raw.email;
  return {
    id: raw.id,
    email: raw.email,
    name,
    firstName: raw.first_name ?? '',
    lastName: raw.last_name ?? '',
    phone: raw.phone ?? '',
    accountType: raw.account_type,
    role: raw.role,
    isB2B: Boolean(raw.is_b2b),
    emailVerified: Boolean(raw.email_verified)
  };
}

export function mapOrder(raw) {
  return {
    number: raw.order_number,
    status: raw.status,
    paymentMethod: raw.payment_method,
    paymentStatus: raw.payment_status,
    total: toNumber(raw.total_amount),
    shipping: toNumber(raw.shipping_amount),
    subtotal: toNumber(raw.subtotal),
    createdAt: raw.created_at,
    items: (raw.items ?? []).map((i) => ({
      productId: i.product_id,
      name: i.name_snapshot,
      qty: i.quantity,
      lineTotal: toNumber(i.line_total)
    }))
  };
}

// Backend categories are Armenian-only; the storefront is trilingual.
const CATEGORY_NAMES = {
  fasteners: { en: 'Fasteners', ru: 'Крепёж' },
  'cutting-abrasives': { en: 'Cutting & Abrasives', ru: 'Режущий и абразивный инструмент' },
  'paint-chemicals': { en: 'Paint & Chemicals', ru: 'Краски и химия' },
  'hand-tools': { en: 'Hand Tools', ru: 'Ручной инструмент' },
  'measuring-tools': { en: 'Measuring Tools', ru: 'Измерительный инструмент' },
  safety: { en: 'Safety & Workwear', ru: 'Безопасность и спецодежда' },
  plumbing: { en: 'Plumbing & Pipes', ru: 'Сантехника и трубы' },
  electrical: { en: 'Electrical', ru: 'Электрика' },
  'door-hardware': { en: 'Door Hardware', ru: 'Дверная фурнитура' },
  construction: { en: 'Construction', ru: 'Строительные материалы' },
  other: { en: 'Other', ru: 'Прочее' }
};

export const mapCategory = (raw, lang = 'hy') => ({
  slug: raw.slug,
  name: (lang !== 'hy' && CATEGORY_NAMES[raw.slug]?.[lang]) || raw.name,
  count: raw.product_count ?? raw.count ?? 0
});

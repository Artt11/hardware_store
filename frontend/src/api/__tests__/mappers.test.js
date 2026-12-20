import { describe, expect, it } from 'vitest';
import { isUuid, mapCart, mapProduct, toNumber } from '../mappers.js';

describe('mappers', () => {
  it('converts decimal strings safely', () => {
    expect(toNumber('4500.00')).toBe(4500);
    expect(toNumber(null)).toBe(0);
    expect(toNumber('abc')).toBe(0);
  });

  it('validates UUIDs (guards stale localStorage wishlist ids)', () => {
    expect(isUuid('3f0c6f2e-8f3a-4f55-9d1a-0c7d4a1b2c3d')).toBe(true);
    expect(isUuid('12')).toBe(false);
    expect(isUuid(5)).toBe(false);
  });

  it('maps a product with localized name and placeholder image', () => {
    const raw = { id: 'a', name: 'Մուրճ', name_en: 'Hammer', price: '1200.00', in_stock: false, category: { slug: 'hand-tools', name: 'X' } };
    expect(mapProduct(raw, 'en')).toMatchObject({ id: 'a', name: 'Hammer', price: 1200, inStock: false, categorySlug: 'hand-tools' });
    expect(mapProduct(raw, 'ru').name).toBe('Մուրճ');
    expect(mapProduct(raw).image).toMatch(/^data:image\/svg/);
  });

  it('maps a cart view using server totals', () => {
    const cart = mapCart({
      items: [{ product_id: 'p1', name: 'A', unit_price: '10.00', quantity: 3, line_total: '30.00', is_available: true }],
      subtotal: '30.00', item_count: 3
    });
    expect(cart.items[0]).toMatchObject({ id: 'p1', qty: 3, lineTotal: 30 });
    expect(cart.subtotal).toBe(30);
    expect(cart.count).toBe(3);
  });
});

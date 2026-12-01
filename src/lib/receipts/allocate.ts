/**
 * Spread a receipt's sales tax over its items, so each item shows what was really paid.
 *
 * Tax goes to the items the receipt taxed, in proportion to their price (if none are marked,
 * it goes over all of them). Works in cents and hands any leftover cent to the biggest items,
 * so the item amounts always add up to the items plus the tax exactly.
 */
export function allocateTax(items: { price: number; taxed: boolean }[], tax: number): number[] {
  const cents = items.map((i) => Math.round(i.price * 100));
  const taxCents = Math.round(Math.max(0, tax) * 100);
  let pool = items.map((i, n) => (i.taxed && cents[n] > 0 ? n : -1)).filter((n) => n >= 0);
  if (pool.length === 0) pool = cents.map((c, n) => (c > 0 ? n : -1)).filter((n) => n >= 0);
  const base = pool.reduce((sum, n) => sum + cents[n], 0);
  const share = cents.map(() => 0);
  if (taxCents > 0 && base > 0) {
    let given = 0;
    for (const n of pool) {
      share[n] = Math.floor((taxCents * cents[n]) / base);
      given += share[n];
    }
    const byPrice = [...pool].sort((a, b) => cents[b] - cents[a] || a - b);
    for (let k = 0; given < taxCents; k++, given++) share[byPrice[k % byPrice.length]] += 1;
  }
  return cents.map((c, n) => (c + share[n]) / 100);
}

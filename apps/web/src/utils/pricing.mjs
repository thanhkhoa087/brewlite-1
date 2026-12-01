export const SIZE_EXTRA = {
  S: 0,
  M: 6000,
  L: 12000,
};

export const PROMO_CODES = {
  SGUFREE: 15000,
};

export function formatVnd(amount) {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
  }).format(Number(amount || 0));
}

export function computeCustomizedUnitPrice(
  basePrice,
  size = 'M',
  toppingPrices = [],
  isBakery = false,
) {
  if (isBakery) {
    return basePrice;
  }

  let sizeExtra = 0;
  if (SIZE_EXTRA[size] !== undefined) {
    sizeExtra = SIZE_EXTRA[size];
  }

  let toppingTotal = 0;
  for (const price of toppingPrices) {
    toppingTotal += Number(price || 0);
  }

  return basePrice + sizeExtra + toppingTotal;
}

export function computeCartSummary(items, promoCode) {
  let subTotal = 0;
  let totalQuantity = 0;

  for (const item of items) {
    subTotal += item.unitPrice * item.quantity;
    totalQuantity += item.quantity;
  }

  const normalizedPromo = promoCode ? promoCode.trim().toUpperCase() : '';
  const discountAmount = PROMO_CODES[normalizedPromo] || 0;
  const finalAmount = Math.max(0, subTotal - discountAmount);

  return { subTotal, totalQuantity, discountAmount, finalAmount };
}

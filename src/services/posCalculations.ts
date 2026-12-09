import { CartItem, PaymentTender, Sale, ZReport } from '../types/pos';

export interface CartCalculationResult {
  subtotal: number;
  discountTotal: number;
  vatTotal: number;
  grandTotal: number;
  itemCount: number;
  vatBreakdown: {
    rate: number;
    base: number;
    tax: number;
  }[];
}

/**
 * Calculates line item total including discount
 */
export function calculateItemTotal(
  unitPrice: number,
  quantity: number,
  discountPercent: number = 0
): number {
  const raw = unitPrice * quantity;
  const discountMultiplier = Math.max(0, 1 - discountPercent / 100);
  return Number((raw * discountMultiplier).toFixed(2));
}

/**
 * Calculates cart subtotal, VAT breakdown, discounts and grand total.
 * Retail prices include VAT (standard in European & Turkish retail markets).
 * VAT base = Gross / (1 + vatRate/100)
 * Tax amount = Gross - VAT base
 */
export function calculateCart(items: CartItem[]): CartCalculationResult {
  let grandTotal = 0;
  let discountTotal = 0;
  let rawSubtotalWithoutDiscounts = 0;

  const vatMap = new Map<number, { base: number; tax: number }>();
  // Initialize standard rates
  [1, 10, 20].forEach((rate) => vatMap.set(rate, { base: 0, tax: 0 }));

  for (const item of items) {
    const itemGross = calculateItemTotal(item.unitPrice, item.quantity, item.discountPercent);
    const itemUndiscounted = item.unitPrice * item.quantity;
    const itemDiscount = itemUndiscounted - itemGross;

    grandTotal += itemGross;
    discountTotal += itemDiscount;
    rawSubtotalWithoutDiscounts += itemUndiscounted;

    const rate = item.vatRate || 10;
    const base = itemGross / (1 + rate / 100);
    const tax = itemGross - base;

    const current = vatMap.get(rate) || { base: 0, tax: 0 };
    vatMap.set(rate, {
      base: current.base + base,
      tax: current.tax + tax,
    });
  }

  const vatBreakdown = Array.from(vatMap.entries())
    .map(([rate, vals]) => ({
      rate,
      base: Number(vals.base.toFixed(2)),
      tax: Number(vals.tax.toFixed(2)),
    }))
    .filter((entry) => entry.base > 0 || entry.tax > 0);

  const vatTotal = Number(
    vatBreakdown.reduce((sum, item) => sum + item.tax, 0).toFixed(2)
  );

  const roundedGrandTotal = Number(grandTotal.toFixed(2));
  const roundedDiscount = Number(discountTotal.toFixed(2));
  const subtotal = Number((roundedGrandTotal - vatTotal).toFixed(2));

  return {
    subtotal,
    discountTotal: roundedDiscount,
    vatTotal,
    grandTotal: roundedGrandTotal,
    itemCount: items.length,
    vatBreakdown,
  };
}

/**
 * Calculates change due for cash or split payment
 */
export function calculateChangeDue(grandTotal: number, tenderedList: PaymentTender[]): {
  totalPaid: number;
  remainingDue: number;
  changeDue: number;
  isFullyPaid: boolean;
} {
  const totalPaid = Number(
    tenderedList.reduce((acc, t) => acc + (t.amount || 0), 0).toFixed(2)
  );
  const diff = Number((totalPaid - grandTotal).toFixed(2));

  return {
    totalPaid,
    remainingDue: diff < 0 ? Math.abs(diff) : 0,
    changeDue: diff > 0 ? diff : 0,
    isFullyPaid: diff >= -0.001,
  };
}

/**
 * Generate End-of-Day Z-Report from sales collection
 */
export function generateZReport(
  sales: Sale[],
  reportNumber: number,
  startTime: number,
  endTime: number,
  countedCash?: number,
  cashierName: string = 'Kasiyer #1'
): ZReport {
  let grossSales = 0;
  let discountTotal = 0;
  let netSales = 0;
  let cashTotal = 0;
  let cardTotal = 0;
  let creditTotal = 0;
  let cancelledCount = 0;
  let cancelledTotal = 0;

  const vatAgg = new Map<number, { base: number; tax: number }>();
  [1, 10, 20].forEach((rate) => vatAgg.set(rate, { base: 0, tax: 0 }));

  const activeSales = sales.filter((s) => {
    if (s.status === 'void' || s.status === 'refunded') {
      cancelledCount++;
      cancelledTotal += s.grandTotal;
      return false;
    }
    return true;
  });

  for (const sale of activeSales) {
    grossSales += sale.grandTotal + sale.discountTotal;
    discountTotal += sale.discountTotal;
    netSales += sale.grandTotal;

    for (const tender of sale.tendered) {
      if (tender.method === 'cash') cashTotal += tender.amount;
      else if (tender.method === 'card') cardTotal += tender.amount;
      else if (tender.method === 'credit') creditTotal += tender.amount;
    }

    // Deduct change from cash
    if (sale.changeDue > 0) {
      cashTotal -= sale.changeDue;
    }

    // Aggregate VAT breakdown
    for (const vat of sale.vatBreakdown) {
      const curr = vatAgg.get(vat.rate) || { base: 0, tax: 0 };
      vatAgg.set(vat.rate, {
        base: curr.base + vat.base,
        tax: curr.tax + vat.tax,
      });
    }
  }

  const vatBreakdown = Array.from(vatAgg.entries())
    .map(([rate, vals]) => ({
      rate,
      base: Number(vals.base.toFixed(2)),
      tax: Number(vals.tax.toFixed(2)),
    }))
    .filter((entry) => entry.base > 0 || entry.tax > 0);

  const roundedCash = Number(Math.max(0, cashTotal).toFixed(2));
  const roundedCard = Number(cardTotal.toFixed(2));
  const roundedCredit = Number(creditTotal.toFixed(2));
  const expectedCashInDrawer = roundedCash;

  const discrepancy =
    countedCash !== undefined
      ? Number((countedCash - expectedCashInDrawer).toFixed(2))
      : undefined;

  return {
    id: `Z-${Date.now()}-${reportNumber}`,
    reportNumber,
    startTime,
    endTime,
    totalSalesCount: activeSales.length,
    grossSales: Number(grossSales.toFixed(2)),
    discountTotal: Number(discountTotal.toFixed(2)),
    netSales: Number(netSales.toFixed(2)),
    vatBreakdown,
    cashTotal: roundedCash,
    cardTotal: roundedCard,
    creditTotal: roundedCredit,
    cancelledCount,
    cancelledTotal: Number(cancelledTotal.toFixed(2)),
    cashInDrawerExpected: expectedCashInDrawer,
    cashInDrawerCounted: countedCash,
    discrepancy,
    cashier: cashierName,
    createdAt: Date.now(),
  };
}

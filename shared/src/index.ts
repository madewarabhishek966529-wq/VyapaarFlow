import type { SaleItem } from './types';

export * from './constants';
export * from './types';
export * from './schemas';
export * from './voiceParser';

export interface BillLineInput {
  productId: string;
  productName: string;
  sku: string;
  unit: string;
  quantity: number;
  costPrice: number;
  unitPrice: number;
  mrp: number;
  discountPercent?: number;
  gstRate: number;
}

export interface CalculatedBill {
  items: SaleItem[];
  subtotal: number;
  billDiscountPercent: number;
  billDiscountAmount: number;
  gstTotal: number;
  roundOff: number;
  grandTotal: number;
  cogsTotal: number;
}

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Computes Indian retail GST-inclusive line items, bill discount, round-off, and COGS.
 * Retail shelf prices in India include GST, so tax is extracted from the post-discount net price.
 */
export function calculateBillTotals(
  rawItems: BillLineInput[],
  billDiscountPercent = 0
): CalculatedBill {
  const safeBillDisc = Math.max(0, Math.min(100, billDiscountPercent || 0));

  let subtotal = 0;
  let cogsTotal = 0;

  const preItems = rawItems.map((item) => {
    const qty = Math.max(0, item.quantity);
    const gross = round2(qty * item.unitPrice);
    const discPct = Math.max(0, Math.min(100, item.discountPercent || 0));
    const discAmt = round2(gross * (discPct / 100));
    const netBeforeBillDisc = round2(gross - discAmt);

    subtotal = round2(subtotal + netBeforeBillDisc);
    cogsTotal = round2(cogsTotal + qty * item.costPrice);

    return {
      item,
      qty,
      discPct,
      discAmt,
      netBeforeBillDisc
    };
  });

  const billDiscountAmount = round2(subtotal * (safeBillDisc / 100));
  const netAfterBillDisc = round2(subtotal - billDiscountAmount);
  const ratio = subtotal > 0 ? netAfterBillDisc / subtotal : 1;

  let gstTotal = 0;

  const items: SaleItem[] = preItems.map(({ item, qty, discPct, discAmt, netBeforeBillDisc }) => {
    const lineTotal = round2(netBeforeBillDisc * ratio);
    const rate = Math.max(0, item.gstRate || 0);
    const taxableValue = rate > 0 ? round2(lineTotal / (1 + rate / 100)) : lineTotal;
    const gstAmount = round2(lineTotal - taxableValue);
    gstTotal = round2(gstTotal + gstAmount);

    return {
      productId: item.productId,
      productName: item.productName,
      sku: item.sku,
      unit: item.unit,
      quantity: qty,
      costPrice: item.costPrice,
      unitPrice: item.unitPrice,
      mrp: item.mrp,
      discountPercent: discPct,
      discountAmount: discAmt,
      gstRate: rate,
      taxableValue,
      gstAmount,
      lineTotal
    };
  });

  const grandTotal = Math.round(netAfterBillDisc);
  const roundOff = round2(grandTotal - netAfterBillDisc);

  return {
    items,
    subtotal,
    billDiscountPercent: safeBillDisc,
    billDiscountAmount,
    gstTotal: round2(gstTotal),
    roundOff,
    grandTotal,
    cogsTotal: round2(cogsTotal)
  };
}

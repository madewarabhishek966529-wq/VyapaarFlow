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
/**
 * Computes Indian retail GST-inclusive line items, bill discount, round-off, and COGS.
 * Retail shelf prices in India include GST, so tax is extracted from the post-discount net price.
 */
export declare function calculateBillTotals(rawItems: BillLineInput[], billDiscountPercent?: number): CalculatedBill;
//# sourceMappingURL=index.d.ts.map
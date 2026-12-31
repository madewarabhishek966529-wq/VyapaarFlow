"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.calculateBillTotals = calculateBillTotals;
__exportStar(require("./constants"), exports);
__exportStar(require("./types"), exports);
__exportStar(require("./schemas"), exports);
__exportStar(require("./voiceParser"), exports);
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
/**
 * Computes Indian retail GST-inclusive line items, bill discount, round-off, and COGS.
 * Retail shelf prices in India include GST, so tax is extracted from the post-discount net price.
 */
function calculateBillTotals(rawItems, billDiscountPercent = 0) {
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
    const items = preItems.map(({ item, qty, discPct, discAmt, netBeforeBillDisc }) => {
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
//# sourceMappingURL=index.js.map
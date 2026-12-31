import type { AppLanguage } from '@vyapaarflow/shared';

export function buildUpiLink(
  upiId: string,
  upiName: string,
  amount: number,
  note: string
): string {
  if (!upiId) return '';
  const params = new URLSearchParams({
    pa: upiId.trim(),
    pn: (upiName || 'VyapaarFlow Store').trim(),
    am: amount.toFixed(2),
    cu: 'INR',
    tn: note.slice(0, 50)
  });
  return `upi://pay?${params.toString()}`;
}

export function formatThermalReceipt(store: any, sale: any): string {
  const width = 34;
  const line = '-'.repeat(width);
  const center = (text: string) => {
    const clean = text.slice(0, width);
    const pad = Math.max(0, Math.floor((width - clean.length) / 2));
    return ' '.repeat(pad) + clean;
  };
  const lr = (left: string, right: string) => {
    const space = Math.max(1, width - left.length - right.length);
    return `${left}${' '.repeat(space)}${right}`;
  };

  const rows: string[] = [
    center(store.name || 'VyapaarFlow Store'),
    ...(store.address ? [center(`${store.address}${store.city ? `, ${store.city}` : ''}`)] : []),
    ...(store.mobile ? [center(`Ph: ${store.mobile}`)] : []),
    ...(store.gstin ? [center(`GSTIN: ${store.gstin}`)] : []),
    line,
    lr(`Bill: ${sale.invoiceNumber}`, new Date(sale.createdAt).toLocaleDateString('en-IN')),
    `Customer: ${sale.customerName || 'Walk-in'}`,
    line,
    lr('Item', 'Qty   Amt'),
    line
  ];

  for (const item of sale.items) {
    rows.push(item.productName.slice(0, width));
    rows.push(
      lr(
        `  ${item.quantity} ${item.unit} x Rs.${item.unitPrice}`,
        `Rs.${Number(item.lineTotal).toFixed(2)}`
      )
    );
  }

  rows.push(line);
  rows.push(lr('Subtotal', `Rs.${Number(sale.subtotal).toFixed(2)}`));
  if (sale.billDiscountAmount > 0) {
    rows.push(lr(`Discount (${sale.billDiscountPercent}%)`, `-Rs.${Number(sale.billDiscountAmount).toFixed(2)}`));
  }
  rows.push(lr('GST Included', `Rs.${Number(sale.gstTotal).toFixed(2)}`));
  if (sale.roundOff !== 0) {
    rows.push(lr('Round Off', `${sale.roundOff > 0 ? '+' : ''}${Number(sale.roundOff).toFixed(2)}`));
  }
  rows.push(line);
  rows.push(lr('GRAND TOTAL', `Rs.${Number(sale.grandTotal).toFixed(2)}`));
  rows.push(lr(`Paid (${sale.paymentMode})`, `Rs.${Number(sale.paidAmount).toFixed(2)}`));
  if (sale.udhaarAmount > 0) {
    rows.push(lr('Added to Udhaar', `Rs.${Number(sale.udhaarAmount).toFixed(2)}`));
  }
  rows.push(line);
  if (store.upiId) {
    rows.push(center(`UPI: ${store.upiId}`));
  }
  if (store.footerNote) {
    rows.push(center(store.footerNote));
  }
  return rows.join('\n');
}

export function buildWhatsAppReminder(
  store: any,
  customer: any,
  lang: AppLanguage = 'en'
): { message: string; whatsappUrl: string; upiLink: string } {
  const amount = Number(customer.udhaarBalance || 0);
  const formattedAmt = `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const upiLink = store.upiId
    ? buildUpiLink(store.upiId, store.upiName || store.name, amount, `Udhaar - ${customer.name}`)
    : '';
  const upiLineEn = store.upiId ? `\nPay easily via UPI: ${store.upiId}` : '';
  const upiLineHi = store.upiId ? `\nUPI से भुगतान करें: ${store.upiId}` : '';
  const upiLineMr = store.upiId ? `\nUPI द्वारे पैसे भरा: ${store.upiId}` : '';

  let message: string;
  if (lang === 'hi') {
    message = `नमस्ते ${customer.name} जी,\n${store.name} में आपका ${formattedAmt} उधार बकाया है। कृपया सुविधा अनुसार भुगतान करने की कृपा करें।${upiLineHi}\nधन्यवाद।`;
  } else if (lang === 'mr') {
    message = `नमस्कार ${customer.name},\n${store.name} कडे तुमची ${formattedAmt} उधारी बाकी आहे. कृपया सोयीनुसार रक्कम जमा करावी.${upiLineMr}\nधन्यवाद.`;
  } else {
    message = `Namaste ${customer.name},\nThis is a gentle payment reminder from ${store.name}. Your pending Udhaar balance is ${formattedAmt}. Kindly settle at your convenience.${upiLineEn}\nThank you.`;
  }

  const digits = String(customer.mobile || '').replace(/\D/g, '');
  const phone = digits.length === 10 ? `91${digits}` : digits;
  const whatsappUrl = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;

  return { message, whatsappUrl, upiLink };
}

export function buildSupplierWhatsAppPO(
  store: any,
  supplierName: string,
  supplierMobile: string,
  items: { productName: string; suggestedQty: number; unit: string }[],
  lang: AppLanguage = 'en'
): { whatsappMessage: string; whatsappUrl: string } {
  const lines = items.map((i, idx) => `${idx + 1}. ${i.productName} — ${i.suggestedQty} ${i.unit}`);
  let whatsappMessage: string;
  if (lang === 'hi') {
    whatsappMessage = `नमस्ते ${supplierName},\n${store.name} के लिए नया स्टॉक ऑर्डर:\n${lines.join('\n')}\nकृपया डिलीवरी समय बताएं। धन्यवाद।`;
  } else if (lang === 'mr') {
    whatsappMessage = `नमस्कार ${supplierName},\n${store.name} साठी पुढील माल ऑर्डर:\n${lines.join('\n')}\nकृपया डिलिव्हरी वेळ कळवा. धन्यवाद.`;
  } else {
    whatsappMessage = `Namaste ${supplierName},\nStock reorder from ${store.name}:\n${lines.join('\n')}\nPlease confirm availability and delivery time. Thank you.`;
  }

  const digits = String(supplierMobile || '').replace(/\D/g, '');
  const phone = digits.length === 10 ? `91${digits}` : digits;
  const whatsappUrl = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(whatsappMessage)}`
    : `https://wa.me/?text=${encodeURIComponent(whatsappMessage)}`;

  return { whatsappMessage, whatsappUrl };
}

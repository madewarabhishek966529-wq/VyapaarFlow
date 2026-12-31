import request from 'supertest';
import { calculateBillTotals, parseVoiceBillCommand } from '@vyapaarflow/shared';
import app from '../src/app';
import { connectDatabase, closeDatabase } from '../src/config/db';

describe('VyapaarFlow Core Features Integration Suite', () => {
  beforeAll(async () => {
    await connectDatabase();
  });

  afterAll(async () => {
    await closeDatabase();
  });

  it('computes GST-inclusive retail bills, discounts, round-off, and COGS accurately', () => {
    const bill = calculateBillTotals(
      [
        {
          productId: 'p1',
          productName: 'Atta 10kg',
          sku: 'ATT-10K',
          unit: 'bag',
          quantity: 2,
          costPrice: 380,
          unitPrice: 420,
          mrp: 450,
          gstRate: 5
        },
        {
          productId: 'p2',
          productName: 'Salt 1kg',
          sku: 'SLT-1K',
          unit: 'pkt',
          quantity: 1,
          costPrice: 20,
          unitPrice: 28,
          mrp: 28,
          gstRate: 0
        }
      ],
      10
    );

    expect(bill.subtotal).toBe(868);
    expect(bill.billDiscountAmount).toBe(86.8);
    expect(bill.grandTotal).toBe(781);
    expect(bill.roundOff).toBe(-0.2);
    expect(bill.cogsTotal).toBe(780);
    expect(bill.gstTotal).toBeGreaterThan(35);
  });

  it('auto-seeds store, inventory, low-stock alerts, udhaar, suppliers, and analytics', async () => {
    const [storeRes, prodRes, analyticsRes] = await Promise.all([
      request(app).get('/api/store'),
      request(app).get('/api/products'),
      request(app).get('/api/analytics/overview?days=30')
    ]);

    expect(storeRes.status).toBe(200);
    expect(storeRes.body.data.name).toContain('Shree Ganesh');
    expect(prodRes.status).toBe(200);
    expect(prodRes.body.data.products.length).toBeGreaterThanOrEqual(14);
    expect(prodRes.body.data.lowStockCount).toBeGreaterThanOrEqual(2);
    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.data.periodRevenue).toBeGreaterThan(0);
    expect(analyticsRes.body.data.gstSummary.length).toBe(5);
  });

  it('creates a split Cash+Udhaar bill, deducts stock, logs udhaar, generates receipt, and reverses cleanly on return', async () => {
    const [prodRes, custRes] = await Promise.all([
      request(app).get('/api/products'),
      request(app).get('/api/customers')
    ]);
    const atta = prodRes.body.data.products.find((p: any) => p.sku === 'ATT-10K');
    const customer = custRes.body.data[0];
    const startStock = atta.stock;
    const startUdhaar = customer.udhaarBalance;

    const saleRes = await request(app)
      .post('/api/sales')
      .send({
        items: [{ productId: atta._id, quantity: 2, discountPercent: 0 }],
        billDiscountPercent: 0,
        paymentMode: 'SPLIT',
        paidAmount: 300,
        customerId: customer._id
      });

    expect(saleRes.status).toBe(201);
    const { sale, receiptText, upiLink } = saleRes.body.data;
    expect(sale.grandTotal).toBe(860);
    expect(sale.paidAmount).toBe(300);
    expect(sale.udhaarAmount).toBe(560);
    expect(receiptText).toContain(sale.invoiceNumber);
    expect(upiLink).toContain('upi://pay?');

    const afterProd = await request(app).get(`/api/products/barcode/${atta.sku}`);
    expect(afterProd.body.data.stock).toBe(startStock - 2);

    const ledgerRes = await request(app).get(`/api/customers/${customer._id}/ledger`);
    expect(ledgerRes.body.data.customer.udhaarBalance).toBe(startUdhaar + 560);

    // Return the bill and verify stock + udhaar reversal
    const returnRes = await request(app).post(`/api/sales/${sale._id}/return`);
    expect(returnRes.status).toBe(200);

    const restoredProd = await request(app).get(`/api/products/barcode/${atta.sku}`);
    expect(restoredProd.body.data.stock).toBe(startStock);

    const restoredLedger = await request(app).get(`/api/customers/${customer._id}/ledger`);
    expect(restoredLedger.body.data.customer.udhaarBalance).toBe(startUdhaar);
  });

  it('records udhaar repayment and generates localized EN/HI/MR WhatsApp payment reminders', async () => {
    const custRes = await request(app).get('/api/customers?onlyWithUdhaar=true');
    const customer = custRes.body.data[0];
    const before = customer.udhaarBalance;

    const payRes = await request(app).post('/api/udhaar/payment').send({
      customerId: customer._id,
      amount: 200,
      paymentMode: 'UPI',
      note: 'Test repayment'
    });
    expect(payRes.status).toBe(201);
    expect(payRes.body.data.customer.udhaarBalance).toBe(before - 200);

    const [enRem, hiRem, mrRem] = await Promise.all([
      request(app).get(`/api/udhaar/reminder/${customer._id}?lang=en`),
      request(app).get(`/api/udhaar/reminder/${customer._id}?lang=hi`),
      request(app).get(`/api/udhaar/reminder/${customer._id}?lang=mr`)
    ]);
    expect(enRem.body.data.whatsappUrl).toContain('https://wa.me/91');
    expect(hiRem.body.data.message).toContain('नमस्ते');
    expect(mrRem.body.data.message).toContain('उधारी');
  });

  it('tracks multi-item supplier purchases, restocks inventory, and records supplier payments', async () => {
    const [supRes, prodRes] = await Promise.all([
      request(app).get('/api/suppliers'),
      request(app).get('/api/products')
    ]);
    const supplier = supRes.body.data.suppliers[0];
    const ghee = prodRes.body.data.products.find((p: any) => p.sku === 'GHE-1L');
    const startPayable = supplier.payableBalance;
    const startStock = ghee.stock;

    const purchaseRes = await request(app)
      .post(`/api/suppliers/${supplier._id}/purchase`)
      .send({
        invoiceNo: 'PO-TEST-01',
        items: [{ productId: ghee._id, quantity: 5, purchasePrice: 580 }],
        paidAmount: 900,
        paymentMode: 'UPI'
      });

    expect(purchaseRes.status).toBe(201);
    expect(purchaseRes.body.data.supplier.payableBalance).toBe(startPayable + 2000);

    const gheeAfter = await request(app).get(`/api/products/barcode/${ghee.sku}`);
    expect(gheeAfter.body.data.stock).toBe(startStock + 5);

    const payRes = await request(app)
      .post(`/api/suppliers/${supplier._id}/payment`)
      .send({ amount: 1000, paymentMode: 'BANK_TRANSFER', note: 'NEFT part payment' });
    expect(payRes.status).toBe(201);
    expect(payRes.body.data.supplier.payableBalance).toBe(startPayable + 1000);
  });

  it('activates SaaS subscription plans and exports sales CSV', async () => {
    const subRes = await request(app)
      .post('/api/subscriptions/activate')
      .send({ planId: 'BUSINESS', cycle: 'YEARLY' });
    expect(subRes.status).toBe(200);
    expect(subRes.body.data.planId).toBe('BUSINESS');
    expect(subRes.body.data.cycle).toBe('YEARLY');

    const csvRes = await request(app).get('/api/analytics/export-csv?days=30');
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('"Invoice"');
  });

  it('parses Hinglish, Hindi, and Marathi voice commands into cart items, customer, and payment mode', async () => {
    const [prodRes, custRes] = await Promise.all([
      request(app).get('/api/products'),
      request(app).get('/api/customers')
    ]);
    const products = prodRes.body.data.products;
    const customers = custRes.body.data;

    const hinglish = parseVoiceBillCommand(
      '2 packet maggi, ek kilo namak aur aadha makkhan Amit ke udhaar mein daal do',
      products,
      customers
    );
    expect(hinglish.items.length).toBe(3);
    expect(hinglish.items.find((i) => i.product.sku === 'MAG-280')?.quantity).toBe(2);
    expect(hinglish.items.find((i) => i.product.sku === 'SLT-1K')?.quantity).toBe(1);
    expect(hinglish.items.find((i) => i.product.sku === 'BTR-500')?.quantity).toBe(0.5);
    expect(hinglish.detectedPaymentMode).toBe('UDHAAR');
    expect(hinglish.detectedCustomer?.name).toContain('Amit');

    const marathi = parseVoiceBillCommand('दोन तांदूळ आणि एक तेल', products, customers);
    expect(marathi.items.find((i) => i.product.sku === 'RIC-5K')?.quantity).toBe(2);
    expect(marathi.items.find((i) => i.product.sku === 'OIL-1L')?.quantity).toBe(1);

    // Unknown spoken product extracts suggestedName & quantity, then matches once created
    const withNew = parseVoiceBillCommand('2 maggi and 3 kilo sugar', products, customers);
    expect(withNew.unmatchedDetails[0]).toMatchObject({
      suggestedName: 'Sugar',
      suggestedQuantity: 3
    });

    const createdSugar = await request(app).post('/api/products').send({
      name: 'Sugar',
      sku: 'SUG-VOICE',
      category: 'General',
      unit: 'kg',
      costPrice: 40,
      sellingPrice: 46,
      mrp: 48,
      gstRate: 5,
      stock: 30,
      minStock: 5
    });
    expect(createdSugar.status).toBe(201);

    const refreshedProds = (await request(app).get('/api/products')).body.data.products;
    const afterCreate = parseVoiceBillCommand('2 maggi and 3 kilo sugar', refreshedProds, customers);
    expect(afterCreate.items.find((i) => i.product.sku === 'SUG-VOICE')?.quantity).toBe(3);
    expect(afterCreate.unmatchedDetails.length).toBe(0);
  });

  it('serves Smart Reorder WhatsApp POs, Morning Udhaar Queue, Repeat Last Bill, and Nightly Galla Tally', async () => {
    const [reorderRes, queueRes, custRes, gallaRes] = await Promise.all([
      request(app).get('/api/analytics/reorder?lang=mr'),
      request(app).get('/api/udhaar/queue'),
      request(app).get('/api/customers'),
      request(app).get('/api/galla/today')
    ]);

    expect(reorderRes.status).toBe(200);
    expect(reorderRes.body.data.urgentItems.length).toBeGreaterThan(0);
    expect(reorderRes.body.data.supplierGroups[0].whatsappUrl).toContain('https://wa.me/');

    expect(queueRes.status).toBe(200);
    expect(queueRes.body.data.length).toBeGreaterThan(0);
    expect(['OVERDUE', 'FOLLOW_UP', 'PROMPT']).toContain(queueRes.body.data[0].riskLevel);

    const amit = custRes.body.data.find((c: any) => c.name.includes('Amit'));
    const lastBillRes = await request(app).get(`/api/sales/customer/${amit._id}/last`);
    expect(lastBillRes.status).toBe(200);
    expect(lastBillRes.body.data?.invoiceNumber).toBeTruthy();

    expect(gallaRes.status).toBe(200);
    const closeRes = await request(app)
      .post('/api/galla/close')
      .send({
        openingCash: 2000,
        denominations: { n500: 5, n200: 2, n100: 3, n50: 2, n20: 0, n10: 0, coins: 0 },
        note: 'Nightly galla tally test'
      });
    expect(closeRes.status).toBe(201);
    expect(closeRes.body.data.countedCash).toBe(3300);
    expect(closeRes.body.data.expectedCash).toBe(2000 + gallaRes.body.data.netCashMovement);
  });

  it('auto-fills product details from GS1 India (890) barcodes and QR codes via lookup-external', async () => {
    const [existingRes, indiaRes, qrRes] = await Promise.all([
      request(app).get('/api/products/lookup-external/8901058852330'),
      request(app).get('/api/products/lookup-external/8901063162211'),
      request(app).get(
        `/api/products/lookup-external/${encodeURIComponent(
          JSON.stringify({ name: 'Patanjali Honey 500g', mrp: 225, unit: 'pcs', barcode: '8904109400012' })
        )}`
      )
    ]);

    expect(existingRes.status).toBe(200);
    expect(existingRes.body.data.foundInShop).toBe(true);
    expect(existingRes.body.data.product.sku).toBe('MAG-280');

    expect(indiaRes.status).toBe(200);
    expect(indiaRes.body.data.foundInShop).toBe(false);
    expect(indiaRes.body.data.source).toBe('indian_catalog');
    expect(indiaRes.body.data.suggestion.name).toContain('Britannia Good Day');
    expect(indiaRes.body.data.suggestion.gstRate).toBe(18);

    expect(qrRes.status).toBe(200);
    expect(qrRes.body.data.source).toBe('qr');
    expect(qrRes.body.data.suggestion.name).toBe('Patanjali Honey 500g');
    expect(qrRes.body.data.suggestion.mrp).toBe(225);
  });
});

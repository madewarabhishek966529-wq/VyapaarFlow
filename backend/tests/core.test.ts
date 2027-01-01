import request from 'supertest';
import { calculateBillTotals, parseVoiceBillCommand } from '@vyapaarflow/shared';
import app from '../src/app';
import { connectDatabase, closeDatabase } from '../src/config/db';
import { bootstrapTestShop, type TestShopContext } from './testFixtures';

describe('VyapaarFlow Core Features & CRUD Integration Suite', () => {
  let ctx: TestShopContext;

  beforeAll(async () => {
    await connectDatabase();
    ctx = await bootstrapTestShop('core');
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

  it('exposes health check and serves store profile, paginated inventory, and analytics', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const [healthRes, storeRes, prodRes, pageRes, analyticsRes, customRangeRes] = await Promise.all([
      request(app).get('/api/health'),
      ctx.ownerAgent.get('/api/store'),
      ctx.ownerAgent.get('/api/products'),
      ctx.ownerAgent.get('/api/products?page=1&limit=3'),
      ctx.ownerAgent.get('/api/analytics/overview?days=30'),
      ctx.ownerAgent.get(`/api/analytics/overview?from=${today}&to=${today}`)
    ]);

    expect(healthRes.status).toBe(200);
    expect(healthRes.body.db).toBe('connected');
    expect(storeRes.status).toBe(200);
    expect(storeRes.body.data.name).toBe('Test Retail Store');
    expect(prodRes.status).toBe(200);
    expect(prodRes.body.data.products.length).toBeGreaterThanOrEqual(8);
    expect(prodRes.body.data.lowStockCount).toBeGreaterThanOrEqual(1);
    expect(prodRes.body.data.outOfStockCount).toBeGreaterThanOrEqual(1);
    expect(pageRes.body.data.products.length).toBe(3);
    expect(pageRes.body.data.pagination.totalPages).toBeGreaterThanOrEqual(3);
    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.data.periodRevenue).toBeGreaterThan(0);
    expect(analyticsRes.body.data.gstSummary.length).toBe(5);
    expect(customRangeRes.status).toBe(200);
    expect(customRangeRes.body.data.dailySeries.length).toBe(1);
  });

  it('supports full Product CRUD, stock adjustments, movements ledger, and soft deletion', async () => {
    const createRes = await ctx.ownerAgent.post('/api/products').send({
      name: 'Organic Jaggery 1kg',
      sku: 'JAG-1K',
      barcode: '8909999000111',
      category: 'Grains & Cereals',
      unit: 'pkt',
      costPrice: 65,
      sellingPrice: 80,
      mrp: 85,
      gstRate: 0,
      stock: 15,
      minStock: 5
    });
    expect(createRes.status).toBe(201);
    const prodId = createRes.body.data._id;

    const updateRes = await ctx.ownerAgent.put(`/api/products/${prodId}`).send({
      sellingPrice: 82,
      stock: 20
    });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.sellingPrice).toBe(82);
    expect(updateRes.body.data.stock).toBe(20);

    const adjOutRes = await ctx.ownerAgent.post(`/api/products/${prodId}/adjust`).send({
      type: 'ADJUST_OUT',
      quantity: 4,
      note: 'Damaged packs'
    });
    expect(adjOutRes.status).toBe(200);
    expect(adjOutRes.body.data.stock).toBe(16);

    const overAdjRes = await ctx.ownerAgent.post(`/api/products/${prodId}/adjust`).send({
      type: 'ADJUST_OUT',
      quantity: 500
    });
    expect(overAdjRes.status).toBe(400);

    const movesRes = await ctx.ownerAgent.get(`/api/products/${prodId}/movements`);
    expect(movesRes.status).toBe(200);
    expect(movesRes.body.data.length).toBeGreaterThanOrEqual(3);

    const delRes = await ctx.ownerAgent.delete(`/api/products/${prodId}`);
    expect(delRes.status).toBe(200);

    const afterDel = await ctx.ownerAgent.get('/api/products/barcode/JAG-1K');
    expect(afterDel.status).toBe(404);
  });

  it('creates split Cash/UPI+Udhaar bills, tracks Galla cash accurately, serves receipt, and reverses cleanly on return', async () => {
    const [prodRes, custRes, gallaBefore] = await Promise.all([
      ctx.ownerAgent.get('/api/products'),
      ctx.ownerAgent.get('/api/customers'),
      ctx.ownerAgent.get('/api/galla/today')
    ]);
    const atta = prodRes.body.data.products.find((p: any) => p.sku === 'ATT-10K');
    const customer = custRes.body.data[0];
    const startStock = atta.stock;
    const startUdhaar = customer.udhaarBalance;
    const startGallaCash = gallaBefore.body.data.cashSales;

    // Split bill where upfront ₹300 is paid via UPI — should NOT inflate cash drawer
    const saleRes = await ctx.ownerAgent.post('/api/sales').send({
      idempotencyKey: 'core-split-upi-01',
      items: [{ productId: atta._id, quantity: 2, discountPercent: 0 }],
      billDiscountPercent: 0,
      paymentMode: 'SPLIT',
      splitPaidMethod: 'UPI',
      paidAmount: 300,
      customerId: customer._id
    });

    expect(saleRes.status).toBe(201);
    const { sale, receiptText, upiLink } = saleRes.body.data;
    expect(sale.grandTotal).toBe(860);
    expect(sale.paidAmount).toBe(300);
    expect(sale.udhaarAmount).toBe(560);
    expect(sale.splitPaidMethod).toBe('UPI');
    expect(receiptText).toContain(sale.invoiceNumber);
    expect(upiLink).toContain('upi://pay?');

    const gallaAfterUpiSplit = await ctx.ownerAgent.get('/api/galla/today');
    expect(gallaAfterUpiSplit.body.data.cashSales).toBe(startGallaCash);

    const receiptFetch = await ctx.ownerAgent.get(`/api/sales/${sale._id}/receipt`);
    expect(receiptFetch.status).toBe(200);
    expect(receiptFetch.body.data.sale.invoiceNumber).toBe(sale.invoiceNumber);

    const salesPage = await ctx.ownerAgent.get('/api/sales?page=1&limit=1');
    expect(salesPage.status).toBe(200);
    expect(salesPage.body.data.length).toBe(1);
    expect(salesPage.body.pagination.total).toBeGreaterThanOrEqual(2);

    const afterProd = await ctx.ownerAgent.get(`/api/products/barcode/${atta.sku}`);
    expect(afterProd.body.data.stock).toBe(startStock - 2);

    const ledgerRes = await ctx.ownerAgent.get(`/api/customers/${customer._id}/ledger`);
    expect(ledgerRes.body.data.customer.udhaarBalance).toBe(startUdhaar + 560);

    // Return the bill and verify stock + udhaar reversal
    const returnRes = await ctx.ownerAgent.post(`/api/sales/${sale._id}/return`);
    expect(returnRes.status).toBe(200);

    const restoredProd = await ctx.ownerAgent.get(`/api/products/barcode/${atta.sku}`);
    expect(restoredProd.body.data.stock).toBe(startStock);

    const restoredLedger = await ctx.ownerAgent.get(`/api/customers/${customer._id}/ledger`);
    expect(restoredLedger.body.data.customer.udhaarBalance).toBe(startUdhaar);
  });

  it('supports Customer CRUD, manual udhaar credit, repayment, summary, and localized EN/HI/MR WhatsApp reminders', async () => {
    const newCust = await ctx.ownerAgent.post('/api/customers').send({
      name: 'Kiran Bhosale',
      mobile: '9822998877',
      address: 'Main Road',
      creditLimit: 5000
    });
    expect(newCust.status).toBe(201);
    const custId = newCust.body.data._id;

    const editCust = await ctx.ownerAgent.put(`/api/customers/${custId}`).send({
      notes: 'Regular evening customer'
    });
    expect(editCust.status).toBe(200);
    expect(editCust.body.data.notes).toBe('Regular evening customer');

    const creditRes = await ctx.ownerAgent.post('/api/udhaar/credit').send({
      customerId: custId,
      amount: 750,
      note: 'Opening khata balance'
    });
    expect(creditRes.status).toBe(201);
    expect(creditRes.body.data.customer.udhaarBalance).toBe(750);

    const payRes = await ctx.ownerAgent.post('/api/udhaar/payment').send({
      customerId: custId,
      amount: 250,
      paymentMode: 'UPI',
      note: 'Test repayment'
    });
    expect(payRes.status).toBe(201);
    expect(payRes.body.data.customer.udhaarBalance).toBe(500);

    const [summaryRes, enRem, hiRem, mrRem] = await Promise.all([
      ctx.ownerAgent.get('/api/udhaar/summary'),
      ctx.ownerAgent.get(`/api/udhaar/reminder/${custId}?lang=en`),
      ctx.ownerAgent.get(`/api/udhaar/reminder/${custId}?lang=hi`),
      ctx.ownerAgent.get(`/api/udhaar/reminder/${custId}?lang=mr`)
    ]);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.totalReceivable).toBeGreaterThanOrEqual(500);
    expect(enRem.body.data.whatsappUrl).toContain('https://wa.me/91');
    expect(hiRem.body.data.message).toContain('नमस्ते');
    expect(mrRem.body.data.message).toContain('उधारी');
  });

  it('supports Supplier CRUD, multi-item purchases, transactions ledger, and supplier payments', async () => {
    const newSup = await ctx.ownerAgent.post('/api/suppliers').send({
      name: 'Deccan Spice Traders',
      contactPerson: 'Mahesh Kadam',
      mobile: '9822554433',
      address: 'Market Road'
    });
    expect(newSup.status).toBe(201);
    const supId = newSup.body.data._id;

    const editSup = await ctx.ownerAgent.put(`/api/suppliers/${supId}`).send({
      gstin: '27AAACD1234F1Z5'
    });
    expect(editSup.status).toBe(200);
    expect(editSup.body.data.gstin).toBe('27AAACD1234F1Z5');

    const prodRes = await ctx.ownerAgent.get('/api/products');
    const ghee = prodRes.body.data.products.find((p: any) => p.sku === 'GHE-1L');
    const startStock = ghee.stock;

    const purchaseRes = await ctx.ownerAgent.post(`/api/suppliers/${supId}/purchase`).send({
      invoiceNo: 'PO-TEST-01',
      items: [{ productId: ghee._id, quantity: 5, purchasePrice: 580 }],
      paidAmount: 900,
      paymentMode: 'UPI'
    });

    expect(purchaseRes.status).toBe(201);
    expect(purchaseRes.body.data.supplier.payableBalance).toBe(2000);

    const gheeAfter = await ctx.ownerAgent.get(`/api/products/barcode/${ghee.sku}`);
    expect(gheeAfter.body.data.stock).toBe(startStock + 5);

    const payRes = await ctx.ownerAgent
      .post(`/api/suppliers/${supId}/payment`)
      .send({ amount: 1000, paymentMode: 'BANK_TRANSFER', note: 'NEFT part payment' });
    expect(payRes.status).toBe(201);
    expect(payRes.body.data.supplier.payableBalance).toBe(1000);

    const txRes = await ctx.ownerAgent.get(`/api/suppliers/${supId}/transactions`);
    expect(txRes.status).toBe(200);
    expect(txRes.body.data.transactions.length).toBe(2);
  });

  it('manages store settings, expenses CRUD, SaaS subscriptions, and CSV export with formula escaping', async () => {
    const updateStoreRes = await ctx.ownerAgent.put('/api/store').send({
      footerNote: 'Thank you for shopping at Test Retail Store.'
    });
    expect(updateStoreRes.status).toBe(200);
    expect(updateStoreRes.body.data.footerNote).toContain('Test Retail Store');

    const expCreate = await ctx.ownerAgent.post('/api/expenses').send({
      category: 'Electricity',
      title: 'Water pump power bill',
      amount: 450,
      paymentMode: 'CASH'
    });
    expect(expCreate.status).toBe(201);
    const expId = expCreate.body.data._id;

    const expList = await ctx.ownerAgent.get('/api/expenses?page=1&limit=10');
    expect(expList.status).toBe(200);
    expect(expList.body.data.expenses.some((e: any) => e._id === expId)).toBe(true);

    const expDel = await ctx.ownerAgent.delete(`/api/expenses/${expId}`);
    expect(expDel.status).toBe(200);

    const subsGet = await ctx.ownerAgent.get('/api/subscriptions');
    expect(subsGet.status).toBe(200);
    expect(subsGet.body.data.plans.length).toBe(3);

    const subRes = await ctx.ownerAgent
      .post('/api/subscriptions/activate')
      .send({ planId: 'BUSINESS', cycle: 'YEARLY' });
    expect(subRes.status).toBe(200);
    expect(subRes.body.data.planId).toBe('BUSINESS');
    expect(subRes.body.data.cycle).toBe('YEARLY');

    // Create a bill with a formula-like customer name to verify CSV formula sanitization
    const prodRes = await ctx.ownerAgent.get('/api/products');
    const salt = prodRes.body.data.products.find((p: any) => p.sku === 'SLT-1K');
    await ctx.ownerAgent.post('/api/sales').send({
      items: [{ productId: salt._id, quantity: 1 }],
      paymentMode: 'CASH',
      customerName: '=CMD()'
    });

    const csvRes = await ctx.ownerAgent.get('/api/analytics/export-csv?days=30');
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('"Invoice"');
    expect(csvRes.text).toContain('"\'=CMD()"');
  });

  it('parses Hinglish, Hindi, and Marathi voice commands into cart items, customer, and payment mode', async () => {
    const [prodRes, custRes] = await Promise.all([
      ctx.ownerAgent.get('/api/products'),
      ctx.ownerAgent.get('/api/customers')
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

    const withNew = parseVoiceBillCommand('2 maggi and 3 kilo sugar', products, customers);
    expect(withNew.unmatchedDetails[0]).toMatchObject({
      suggestedName: 'Sugar',
      suggestedQuantity: 3
    });

    const createdSugar = await ctx.ownerAgent.post('/api/products').send({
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

    const refreshedProds = (await ctx.ownerAgent.get('/api/products')).body.data.products;
    const afterCreate = parseVoiceBillCommand('2 maggi and 3 kilo sugar', refreshedProds, customers);
    expect(afterCreate.items.find((i) => i.product.sku === 'SUG-VOICE')?.quantity).toBe(3);
    expect(afterCreate.unmatchedDetails.length).toBe(0);
  });

  it('serves Smart Reorder WhatsApp POs, Morning Udhaar Queue, Repeat Last Bill, and Nightly Galla Tally', async () => {
    const [reorderRes, queueRes, custRes, gallaRes] = await Promise.all([
      ctx.ownerAgent.get('/api/analytics/reorder?lang=mr'),
      ctx.ownerAgent.get('/api/udhaar/queue'),
      ctx.ownerAgent.get('/api/customers'),
      ctx.ownerAgent.get('/api/galla/today')
    ]);

    expect(reorderRes.status).toBe(200);
    expect(reorderRes.body.data.urgentItems.length).toBeGreaterThan(0);
    expect(reorderRes.body.data.supplierGroups[0].whatsappUrl).toContain('https://wa.me/');

    expect(queueRes.status).toBe(200);
    expect(queueRes.body.data.length).toBeGreaterThan(0);
    expect(['OVERDUE', 'FOLLOW_UP', 'PROMPT']).toContain(queueRes.body.data[0].riskLevel);

    const amit = custRes.body.data.find((c: any) => c.name.includes('Amit'));
    const lastBillRes = await ctx.ownerAgent.get(`/api/sales/customer/${amit._id}/last`);
    expect(lastBillRes.status).toBe(200);
    expect(lastBillRes.body.data?.invoiceNumber).toBeTruthy();

    expect(gallaRes.status).toBe(200);
    expect(gallaRes.body.data.suggestedOpeningCash).toBe(0);
    const closeRes = await ctx.ownerAgent.post('/api/galla/close').send({
      openingCash: 2000,
      denominations: { n500: 5, n200: 2, n100: 3, n50: 2, n20: 0, n10: 0, coins: 0 },
      note: 'Nightly galla tally test'
    });
    expect(closeRes.status).toBe(201);
    expect(closeRes.body.data.countedCash).toBe(3300);
    expect(closeRes.body.data.expectedCash).toBe(2000 + gallaRes.body.data.netCashMovement);
  });

  it('resolves shop barcodes, structured QR payloads, and manual fallback via lookup-external', async () => {
    const [existingRes, unknown890Res, qrRes] = await Promise.all([
      ctx.ownerAgent.get('/api/products/lookup-external/8901058852330'),
      ctx.ownerAgent.get('/api/products/lookup-external/8901063162211'),
      ctx.ownerAgent.get(
        `/api/products/lookup-external/${encodeURIComponent(
          JSON.stringify({ name: 'Patanjali Honey 500g', mrp: 225, unit: 'pcs', barcode: '8904109400012' })
        )}`
      )
    ]);

    expect(existingRes.status).toBe(200);
    expect(existingRes.body.data.foundInShop).toBe(true);
    expect(existingRes.body.data.product.sku).toBe('MAG-280');

    expect(unknown890Res.status).toBe(200);
    expect(unknown890Res.body.data.foundInShop).toBe(false);
    expect(unknown890Res.body.data.source).toBe('manual');
    expect(unknown890Res.body.data.suggestion.barcode).toBe('8901063162211');

    expect(qrRes.status).toBe(200);
    expect(qrRes.body.data.source).toBe('qr');
    expect(qrRes.body.data.suggestion.name).toBe('Patanjali Honey 500g');
    expect(qrRes.body.data.suggestion.mrp).toBe(225);
  });
});

import request from 'supertest';
import app from '../src/app';
import { connectDatabase, closeDatabase } from '../src/config/db';
import { ensureSeededStore } from '../src/services/seed';
import {
  fetchOpenFoodFacts,
  getBarcodeCircuitState,
  resetBarcodeLookupState
} from '../src/services/barcodeLookup';

describe('Concurrency, Idempotency, Quotas & External Reliability Suite', () => {
  const ownerAgent = request.agent(app);

  beforeAll(async () => {
    await connectDatabase();
    await ensureSeededStore();
    const loginRes = await ownerAgent
      .post('/api/auth/login')
      .send({ email: 'ramesh@ganeshkirana.in', password: 'Demo@1234' });
    expect(loginRes.status).toBe(200);
  });

  afterAll(async () => {
    await closeDatabase();
  });

  it('deduplicates concurrent checkout submissions with the same idempotencyKey and deducts stock only once', async () => {
    const prodRes = await ownerAgent.get('/api/products');
    const salt = prodRes.body.data.products.find((p: any) => p.sku === 'SLT-1K');
    const beforeStock = salt.stock;

    const payload = {
      idempotencyKey: 'idem-concurrent-sale-001',
      items: [{ productId: salt._id, quantity: 3 }],
      paymentMode: 'CASH'
    };

    const responses = await Promise.all([
      ownerAgent.post('/api/sales').send(payload),
      ownerAgent.post('/api/sales').send(payload),
      ownerAgent.post('/api/sales').send(payload)
    ]);

    const invoiceNumbers = new Set(responses.map((r) => r.body.data?.sale?.invoiceNumber));
    expect(responses.every((r) => r.status === 200 || r.status === 201)).toBe(true);
    expect(invoiceNumbers.size).toBe(1);

    const afterSalt = await ownerAgent.get(`/api/products/barcode/${salt.sku}`);
    expect(afterSalt.body.data.stock).toBe(beforeStock - 3);
  });

  it('prevents double stock restoration and double udhaar reversal on concurrent bill returns', async () => {
    const [prodRes, custRes] = await Promise.all([
      ownerAgent.get('/api/products'),
      ownerAgent.get('/api/customers')
    ]);
    const maggi = prodRes.body.data.products.find((p: any) => p.sku === 'MAG-280');
    const customer = custRes.body.data[0];
    const startStock = maggi.stock;
    const startUdhaar = customer.udhaarBalance;

    const saleRes = await ownerAgent.post('/api/sales').send({
      items: [{ productId: maggi._id, quantity: 4 }],
      paymentMode: 'UDHAAR',
      customerId: customer._id
    });
    expect(saleRes.status).toBe(201);
    const saleId = saleRes.body.data.sale._id;

    const [ret1, ret2] = await Promise.all([
      ownerAgent.post(`/api/sales/${saleId}/return`),
      ownerAgent.post(`/api/sales/${saleId}/return`)
    ]);

    const statuses = [ret1.status, ret2.status].sort();
    expect(statuses).toEqual([200, 400]);

    const [afterMaggi, afterLedger] = await Promise.all([
      ownerAgent.get(`/api/products/barcode/${maggi.sku}`),
      ownerAgent.get(`/api/customers/${customer._id}/ledger`)
    ]);
    expect(afterMaggi.body.data.stock).toBe(startStock);
    expect(afterLedger.body.data.customer.udhaarBalance).toBe(startUdhaar);
  });

  it('prevents concurrent Udhaar and Supplier payment overdrafts atomically', async () => {
    // Customer with ₹500 balance receiving two concurrent ₹400 payments
    const cust = await ownerAgent.post('/api/customers').send({
      name: 'Race Test Customer',
      mobile: '9800112233',
      creditLimit: 5000
    });
    const custId = cust.body.data._id;
    await ownerAgent.post('/api/udhaar/credit').send({ customerId: custId, amount: 500 });

    const [p1, p2] = await Promise.all([
      ownerAgent.post('/api/udhaar/payment').send({ customerId: custId, amount: 400, paymentMode: 'CASH' }),
      ownerAgent.post('/api/udhaar/payment').send({ customerId: custId, amount: 400, paymentMode: 'CASH' })
    ]);
    expect([p1.status, p2.status].sort()).toEqual([201, 400]);

    const finalCust = await ownerAgent.get(`/api/customers/${custId}/ledger`);
    expect(finalCust.body.data.customer.udhaarBalance).toBe(100);

    // Supplier with ₹600 payable receiving two concurrent ₹500 payments
    const sup = await ownerAgent.post('/api/suppliers').send({
      name: 'Race Test Supplier',
      mobile: '9800998877'
    });
    const supId = sup.body.data._id;
    const prodRes = await ownerAgent.get('/api/products');
    const prod = prodRes.body.data.products[0];
    await ownerAgent.post(`/api/suppliers/${supId}/purchase`).send({
      invoiceNo: 'PO-RACE-1',
      items: [{ productId: prod._id, quantity: 1, purchasePrice: 600 }],
      paidAmount: 0,
      paymentMode: 'UPI'
    });

    const [sp1, sp2] = await Promise.all([
      ownerAgent.post(`/api/suppliers/${supId}/payment`).send({ amount: 500, paymentMode: 'UPI' }),
      ownerAgent.post(`/api/suppliers/${supId}/payment`).send({ amount: 500, paymentMode: 'UPI' })
    ]);
    expect([sp1.status, sp2.status].sort()).toEqual([201, 400]);

    const finalSup = await ownerAgent.get(`/api/suppliers/${supId}/transactions`);
    expect(finalSup.body.data.supplier.payableBalance).toBe(100);
  });

  it('rolls back earlier line stock cleanly when a later line in a multi-item bill lacks inventory', async () => {
    const prodRes = await ownerAgent.get('/api/products');
    const oil = prodRes.body.data.products.find((p: any) => p.sku === 'OIL-1L');
    const ghee = prodRes.body.data.products.find((p: any) => p.sku === 'GHE-1L');
    const startOilStock = oil.stock;

    const failedSale = await ownerAgent.post('/api/sales').send({
      items: [
        { productId: oil._id, quantity: 2 },
        { productId: ghee._id, quantity: 999 }
      ],
      paymentMode: 'CASH'
    });
    expect(failedSale.status).toBe(400);

    const oilAfter = await ownerAgent.get(`/api/products/barcode/${oil.sku}`);
    expect(oilAfter.body.data.stock).toBe(startOilStock);
  });

  it('enforces the Starter (FREE) plan 25-product limit on new shop accounts', async () => {
    const starterAgent = request.agent(app);
    const reg = await starterAgent.post('/api/auth/register').send({
      name: 'Starter Shopkeeper',
      shopName: 'Mini Kirana',
      mobile: '9811223344',
      email: 'starter@minikirana.in',
      password: 'Starter@1234'
    });
    expect(reg.status).toBe(201);

    for (let i = 1; i <= 25; i++) {
      const r = await starterAgent.post('/api/products').send({
        name: `Starter Item ${i}`,
        sku: `STR-${i}`,
        category: 'General',
        unit: 'pcs',
        costPrice: 10,
        sellingPrice: 15,
        mrp: 15,
        gstRate: 0,
        stock: 10,
        minStock: 2
      });
      expect(r.status).toBe(201);
    }

    const blocked26 = await starterAgent.post('/api/products').send({
      name: 'Starter Item 26',
      sku: 'STR-26',
      category: 'General',
      unit: 'pcs',
      costPrice: 10,
      sellingPrice: 15,
      mrp: 15,
      gstRate: 0,
      stock: 10,
      minStock: 2
    });
    expect(blocked26.status).toBe(403);
    expect(blocked26.body.message).toMatch(/upgrade/i);
  });

  it('caches Open Food Facts barcode lookups and opens circuit breaker after repeated network failures', async () => {
    resetBarcodeLookupState();
    const originalFetch = global.fetch;

    try {
      // 1. Positive response gets cached (fetch invoked only once for two lookups)
      const okFetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          product: {
            product_name: 'Digestive Biscuits',
            brands: 'Britannia',
            quantity: '400g',
            categories_tags: ['en:biscuits']
          }
        })
      });
      (global as any).fetch = okFetch;

      const first = await fetchOpenFoodFacts('8909999123456', true);
      const second = await fetchOpenFoodFacts('8909999123456', true);
      expect(first?.name).toContain('Britannia');
      expect(second?.name).toBe(first?.name);
      expect(okFetch).toHaveBeenCalledTimes(1);

      // 2. Repeated transport failures open the circuit breaker after 3 failures
      resetBarcodeLookupState();
      const failingFetch = jest.fn().mockRejectedValue(new Error('Network timeout'));
      (global as any).fetch = failingFetch;

      await fetchOpenFoodFacts('8900000000001', true);
      await fetchOpenFoodFacts('8900000000002', true);
      await fetchOpenFoodFacts('8900000000003', true);
      expect(getBarcodeCircuitState().isOpen).toBe(true);

      const callsBeforeOpen = failingFetch.mock.calls.length;
      const fastFail = await fetchOpenFoodFacts('8900000000004', true);
      expect(fastFail).toBeNull();
      expect(failingFetch.mock.calls.length).toBe(callsBeforeOpen);
    } finally {
      (global as any).fetch = originalFetch;
      resetBarcodeLookupState();
    }
  });
});

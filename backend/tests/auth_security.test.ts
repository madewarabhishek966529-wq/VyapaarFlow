import request from 'supertest';
import app from '../src/app';
import { connectDatabase, closeDatabase } from '../src/config/db';
import { ensureSeededStore } from '../src/services/seed';
import { redactSensitive } from '../src/services/logger';

describe('Authentication, Session Security, RBAC, IDOR & Input Hardening Suite', () => {
  const ownerA = request.agent(app);
  const cashierA = request.agent(app);
  const managerA = request.agent(app);
  const tenantB = request.agent(app);

  beforeAll(async () => {
    await connectDatabase();
    await ensureSeededStore();

    const [ownerLogin, cashierLogin] = await Promise.all([
      ownerA.post('/api/auth/login').send({ email: 'ramesh@ganeshkirana.in', password: 'Demo@1234' }),
      cashierA.post('/api/auth/login').send({ email: 'staff@ganeshkirana.in', password: 'Staff@1234' })
    ]);
    expect(ownerLogin.status).toBe(200);
    expect(cashierLogin.status).toBe(200);
  });

  afterAll(async () => {
    await closeDatabase();
  });

  it('rejects unauthenticated requests across all protected API routes with 401', async () => {
    const endpoints = [
      '/api/auth/me',
      '/api/store',
      '/api/products',
      '/api/sales',
      '/api/customers',
      '/api/suppliers',
      '/api/expenses',
      '/api/analytics/overview',
      '/api/galla/today',
      '/api/subscriptions'
    ];

    const responses = await Promise.all(endpoints.map((ep) => request(app).get(ep)));
    for (const res of responses) {
      expect(res.status).toBe(401);
    }
  });

  it('registers Tenant B with HttpOnly SameSite cookies, rotates refresh tokens, and revokes on logout', async () => {
    const regRes = await tenantB.post('/api/auth/register').send({
      name: 'Priya Deshpande',
      shopName: 'Deshpande Supermart',
      mobile: '9823001122',
      city: 'Nashik',
      email: 'priya@deshpandemart.in',
      password: 'StrongPassword@1'
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.data.user.role).toBe('OWNER');
    expect(regRes.body.data.store.name).toBe('Deshpande Supermart');

    const rawCookies = regRes.headers['set-cookie'];
    const cookies: string[] = Array.isArray(rawCookies)
      ? rawCookies
      : rawCookies
        ? [rawCookies]
        : [];
    expect(cookies.some((c) => c.startsWith('vf_access=') && c.includes('HttpOnly') && c.includes('SameSite=Lax'))).toBe(true);
    expect(cookies.some((c) => c.startsWith('vf_refresh=') && c.includes('HttpOnly') && c.includes('Path=/api/auth'))).toBe(true);

    // Duplicate email returns 409
    const dupRes = await request(app).post('/api/auth/register').send({
      name: 'Duplicate',
      shopName: 'Dup Shop',
      mobile: '9823001123',
      email: 'priya@deshpandemart.in',
      password: 'StrongPassword@1'
    });
    expect(dupRes.status).toBe(409);

    // Authenticated /api/auth/me returns user and store profile
    const meRes = await tenantB.get('/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.email).toBe('priya@deshpandemart.in');
    expect(meRes.body.data.store.name).toBe('Deshpande Supermart');

    // Refresh works cleanly while session is active
    const refreshRes = await tenantB.post('/api/auth/refresh');
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.user.email).toBe('priya@deshpandemart.in');

    // Logout revokes refresh token
    const rawRefreshCookies = refreshRes.headers['set-cookie'];
    const refreshCookies: string[] = Array.isArray(rawRefreshCookies)
      ? rawRefreshCookies
      : rawRefreshCookies
        ? [rawRefreshCookies]
        : [];
    const savedCookie = refreshCookies.find((c) => c.startsWith('vf_refresh='));
    const logoutRes = await tenantB.post('/api/auth/logout');
    expect(logoutRes.status).toBe(200);

    const revokedRefresh = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', savedCookie || '');
    expect(revokedRefresh.status).toBe(401);

    // Re-login Tenant B for IDOR tests below
    const reLogin = await tenantB
      .post('/api/auth/login')
      .send({ email: 'priya@deshpandemart.in', password: 'StrongPassword@1' });
    expect(reLogin.status).toBe(200);
  });

  it('completes password reset flow without leaking account existence and invalidates old password', async () => {
    // Unknown email returns the same generic 200 without devResetToken
    const unknownRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'nobody@example.com' });
    expect(unknownRes.status).toBe(200);
    expect(unknownRes.body.devResetToken).toBeUndefined();

    // Known email issues reset token in dev/test
    const knownRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'priya@deshpandemart.in' });
    expect(knownRes.status).toBe(200);
    expect(knownRes.body.devResetToken).toBeTruthy();

    // Wrong token fails
    const badReset = await request(app).post('/api/auth/reset-password').send({
      email: 'priya@deshpandemart.in',
      token: '000000000000000000000000',
      newPassword: 'NewPassword@2'
    });
    expect(badReset.status).toBe(400);

    // Valid token updates password
    const okReset = await request(app).post('/api/auth/reset-password').send({
      email: 'priya@deshpandemart.in',
      token: knownRes.body.devResetToken,
      newPassword: 'NewPassword@2'
    });
    expect(okReset.status).toBe(200);

    const oldLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'priya@deshpandemart.in', password: 'StrongPassword@1' });
    expect(oldLogin.status).toBe(401);

    const newLogin = await tenantB
      .post('/api/auth/login')
      .send({ email: 'priya@deshpandemart.in', password: 'NewPassword@2' });
    expect(newLogin.status).toBe(200);
  });

  it('enforces OWNER, MANAGER, and CASHIER RBAC boundaries across sensitive mutations', async () => {
    // Owner creates a Manager account
    const createMgr = await ownerA.post('/api/auth/staff').send({
      name: 'Neha Joshi',
      email: 'manager@ganeshkirana.in',
      password: 'Manager@1234',
      role: 'MANAGER'
    });
    expect(createMgr.status).toBe(201);

    const staffList = await ownerA.get('/api/auth/staff');
    expect(staffList.status).toBe(200);
    expect(staffList.body.data.length).toBe(3);

    const mgrLogin = await managerA
      .post('/api/auth/login')
      .send({ email: 'manager@ganeshkirana.in', password: 'Manager@1234' });
    expect(mgrLogin.status).toBe(200);

    const prodRes = await ownerA.get('/api/products');
    const firstProd = prodRes.body.data.products[0];
    const salesRes = await ownerA.get('/api/sales');
    const firstSale = salesRes.body.data[0];
    const expRes = await ownerA.get('/api/expenses');
    const firstExp = expRes.body.data.expenses[0];

    // Cashier CAN bill at counter
    const cashierBill = await cashierA.post('/api/sales').send({
      items: [{ productId: firstProd._id, quantity: 1 }],
      paymentMode: 'CASH'
    });
    expect(cashierBill.status).toBe(201);

    // Cashier CANNOT mutate catalog, return bills, change store/plans, close galla, delete expenses, or manage staff
    const cashierForbidden = await Promise.all([
      cashierA.post('/api/products').send({ name: 'X', sku: 'X-1', category: 'General', unit: 'pcs', costPrice: 1, sellingPrice: 2, mrp: 2, gstRate: 0, stock: 1, minStock: 1 }),
      cashierA.put(`/api/products/${firstProd._id}`).send({ sellingPrice: 999 }),
      cashierA.delete(`/api/products/${firstProd._id}`),
      cashierA.post(`/api/products/${firstProd._id}/adjust`).send({ type: 'ADJUST_IN', quantity: 5 }),
      cashierA.post(`/api/sales/${firstSale._id}/return`),
      cashierA.put('/api/store').send({ name: 'Hacked Shop' }),
      cashierA.post('/api/subscriptions/activate').send({ planId: 'BUSINESS', cycle: 'MONTHLY' }),
      cashierA.delete(`/api/expenses/${firstExp._id}`),
      cashierA.post('/api/galla/close').send({ openingCash: 100, denominations: { n500: 1, n200: 0, n100: 0, n50: 0, n20: 0, n10: 0, coins: 0 } }),
      cashierA.get('/api/auth/staff')
    ]);
    for (const res of cashierForbidden) {
      expect(res.status).toBe(403);
    }

    // Manager CAN adjust stock, but CANNOT activate subscriptions or manage staff (Owner-only)
    const mgrAdj = await managerA
      .post(`/api/products/${firstProd._id}/adjust`)
      .send({ type: 'ADJUST_IN', quantity: 1, note: 'Manager count' });
    expect(mgrAdj.status).toBe(200);

    const [mgrSub, mgrStaff] = await Promise.all([
      managerA.post('/api/subscriptions/activate').send({ planId: 'BUSINESS', cycle: 'MONTHLY' }),
      managerA.get('/api/auth/staff')
    ]);
    expect(mgrSub.status).toBe(403);
    expect(mgrStaff.status).toBe(403);
  });

  it('prevents cross-tenant IDOR across products, sales, customers, suppliers, and expenses', async () => {
    const [prodsA, salesA, custsA, supsA, expsA] = await Promise.all([
      ownerA.get('/api/products'),
      ownerA.get('/api/sales'),
      ownerA.get('/api/customers'),
      ownerA.get('/api/suppliers'),
      ownerA.get('/api/expenses')
    ]);

    const prodA = prodsA.body.data.products[0];
    const saleA = salesA.body.data[0];
    const custA = custsA.body.data[0];
    const supA = supsA.body.data.suppliers[0];
    const expA = expsA.body.data.expenses[0];

    // Tenant B sees zero records belonging to Tenant A
    const [prodsB, salesB, custsB, supsB, expsB] = await Promise.all([
      tenantB.get('/api/products'),
      tenantB.get('/api/sales'),
      tenantB.get('/api/customers'),
      tenantB.get('/api/suppliers'),
      tenantB.get('/api/expenses')
    ]);
    expect(prodsB.body.data.products.length).toBe(0);
    expect(salesB.body.data.length).toBe(0);
    expect(custsB.body.data.length).toBe(0);
    expect(supsB.body.data.suppliers.length).toBe(0);
    expect(expsB.body.data.expenses.length).toBe(0);

    // Direct object-ID targeting by Tenant B must fail with 404 (or 400 on adjust)
    const idorAttempts = await Promise.all([
      tenantB.put(`/api/products/${prodA._id}`).send({ sellingPrice: 1 }),
      tenantB.delete(`/api/products/${prodA._id}`),
      tenantB.get(`/api/sales/${saleA._id}/receipt`),
      tenantB.post(`/api/sales/${saleA._id}/return`),
      tenantB.get(`/api/customers/${custA._id}/ledger`),
      tenantB.post('/api/udhaar/payment').send({ customerId: custA._id, amount: 10, paymentMode: 'CASH' }),
      tenantB.get(`/api/udhaar/reminder/${custA._id}`),
      tenantB.get(`/api/suppliers/${supA._id}/transactions`),
      tenantB.post(`/api/suppliers/${supA._id}/payment`).send({ amount: 10, paymentMode: 'CASH' }),
      tenantB.delete(`/api/expenses/${expA._id}`)
    ]);

    for (const res of idorAttempts) {
      expect(res.status).toBe(404);
    }
  });

  it('strips NoSQL operators, rejects invalid ObjectIds/dates/payloads, and enforces auth rate limiting', async () => {
    // NoSQL operator injection attempt
    const nosqlRes = await request(app)
      .post('/api/auth/login')
      .send({ email: { $gt: '' }, password: 'Demo@1234' });
    expect(nosqlRes.status).toBe(400);

    // Invalid ObjectIds & dates & oversized barcode
    const [badId1, badId2, badDate, invertedDate, hugeBarcode] = await Promise.all([
      ownerA.get('/api/sales/not-a-valid-id/receipt'),
      ownerA.get('/api/customers/not-a-valid-id/ledger'),
      ownerA.get('/api/analytics/overview?from=invalid-date'),
      ownerA.get('/api/analytics/overview?from=2026-06-10&to=2026-06-01'),
      ownerA.get(`/api/products/lookup-external/${'8'.repeat(600)}`)
    ]);
    expect(badId1.status).toBe(400);
    expect(badId2.status).toBe(400);
    expect(badDate.status).toBe(400);
    expect(invertedDate.status).toBe(400);
    expect(hugeBarcode.status).toBe(400);

    // Rate limiting check (authRateLimiter allows 15 requests per 15 min)
    let saw429 = false;
    for (let i = 0; i < 17; i++) {
      const res = await request(app)
        .post('/api/auth/login')
        .set('x-test-rate-limit', '1')
        .send({ email: 'ramesh@ganeshkirana.in', password: 'WrongPassword1' });
      if (res.status === 429) {
        saw429 = true;
        expect(res.body.message).toMatch(/too many/i);
        break;
      }
    }
    expect(saw429).toBe(true);
  });

  it('redacts sensitive secrets from structured logs, attaches X-Request-Id, and compresses JSON payloads', async () => {
    const redacted = redactSensitive({
      email: 'ramesh@ganeshkirana.in',
      password: 'plain-password',
      nested: { refreshToken: 'abc', authorization: 'Bearer xyz', cookie: 'vf_access=1' },
      note: 'safe'
    }) as any;

    expect(redacted.email).toBe('ramesh@ganeshkirana.in');
    expect(redacted.note).toBe('safe');
    expect(redacted.password).toBe('[REDACTED]');
    expect(redacted.nested.refreshToken).toBe('[REDACTED]');
    expect(redacted.nested.authorization).toBe('[REDACTED]');
    expect(redacted.nested.cookie).toBe('[REDACTED]');

    const compressedRes = await ownerA
      .get('/api/products')
      .set('Accept-Encoding', 'gzip');
    expect(compressedRes.status).toBe(200);
    expect(compressedRes.headers['x-request-id']).toBeTruthy();
    expect(compressedRes.headers['content-encoding']).toBe('gzip');
  });
});

import fs from 'fs';
import request from 'supertest';
import app from '../src/app';
import { connectDatabase, closeDatabase } from '../src/config/db';
import { redactSensitive } from '../src/services/logger';
import { formatCsvCell, getStoreBackupDirs } from '../src/services/backupService';
import * as supabaseAuth from '../src/services/supabaseAuth';
import { bootstrapTestShop, type TestShopContext } from './testFixtures';

describe('Authentication, Session Security, RBAC, IDOR & Input Hardening Suite', () => {
  let ctxA: TestShopContext;
  const managerA = request.agent(app);
  const tenantB = request.agent(app);

  beforeAll(async () => {
    await connectDatabase();
    ctxA = await bootstrapTestShop('sec');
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
    const createMgr = await ctxA.ownerAgent.post('/api/auth/staff').send({
      name: 'Neha Joshi',
      email: 'manager@testshop.local',
      password: 'Manager@1234',
      role: 'MANAGER'
    });
    expect(createMgr.status).toBe(201);

    const staffList = await ctxA.ownerAgent.get('/api/auth/staff');
    expect(staffList.status).toBe(200);
    expect(staffList.body.data.length).toBe(3);

    const mgrLogin = await managerA
      .post('/api/auth/login')
      .send({ email: 'manager@testshop.local', password: 'Manager@1234' });
    expect(mgrLogin.status).toBe(200);

    const prodRes = await ctxA.ownerAgent.get('/api/products');
    const firstProd = prodRes.body.data.products[0];
    const salesRes = await ctxA.ownerAgent.get('/api/sales');
    const firstSale = salesRes.body.data[0];
    const expRes = await ctxA.ownerAgent.get('/api/expenses');
    const firstExp = expRes.body.data.expenses[0];

    // Cashier CAN bill at counter
    const cashierBill = await ctxA.cashierAgent.post('/api/sales').send({
      items: [{ productId: firstProd._id, quantity: 1 }],
      paymentMode: 'CASH'
    });
    expect(cashierBill.status).toBe(201);

    // Cashier CANNOT mutate catalog, return bills, change store/plans, close galla, delete expenses, or manage staff
    const cashierForbidden = await Promise.all([
      ctxA.cashierAgent.post('/api/products').send({ name: 'X', sku: 'X-1', category: 'General', unit: 'pcs', costPrice: 1, sellingPrice: 2, mrp: 2, gstRate: 0, stock: 1, minStock: 1 }),
      ctxA.cashierAgent.put(`/api/products/${firstProd._id}`).send({ sellingPrice: 999 }),
      ctxA.cashierAgent.delete(`/api/products/${firstProd._id}`),
      ctxA.cashierAgent.post(`/api/products/${firstProd._id}/adjust`).send({ type: 'ADJUST_IN', quantity: 5 }),
      ctxA.cashierAgent.post(`/api/sales/${firstSale._id}/return`),
      ctxA.cashierAgent.put('/api/store').send({ name: 'Hacked Shop' }),
      ctxA.cashierAgent.post('/api/subscriptions/activate').send({ planId: 'BUSINESS', cycle: 'MONTHLY' }),
      ctxA.cashierAgent.delete(`/api/expenses/${firstExp._id}`),
      ctxA.cashierAgent.post('/api/galla/close').send({ openingCash: 100, denominations: { n500: 1, n200: 0, n100: 0, n50: 0, n20: 0, n10: 0, coins: 0 } }),
      ctxA.cashierAgent.get('/api/auth/staff')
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
      ctxA.ownerAgent.get('/api/products'),
      ctxA.ownerAgent.get('/api/sales'),
      ctxA.ownerAgent.get('/api/customers'),
      ctxA.ownerAgent.get('/api/suppliers'),
      ctxA.ownerAgent.get('/api/expenses')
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
      ctxA.ownerAgent.get('/api/sales/not-a-valid-id/receipt'),
      ctxA.ownerAgent.get('/api/customers/not-a-valid-id/ledger'),
      ctxA.ownerAgent.get('/api/analytics/overview?from=invalid-date'),
      ctxA.ownerAgent.get('/api/analytics/overview?from=2026-06-10&to=2026-06-01'),
      ctxA.ownerAgent.get(`/api/products/lookup-external/${'8'.repeat(600)}`)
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
        .send({ email: ctxA.ownerEmail, password: 'WrongPassword1' });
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
      email: ctxA.ownerEmail,
      password: 'plain-password',
      nested: { refreshToken: 'abc', authorization: 'Bearer xyz', cookie: 'vf_access=1' },
      note: 'safe'
    }) as any;

    expect(redacted.email).toBe(ctxA.ownerEmail);
    expect(redacted.note).toBe('safe');
    expect(redacted.password).toBe('[REDACTED]');
    expect(redacted.nested.refreshToken).toBe('[REDACTED]');
    expect(redacted.nested.authorization).toBe('[REDACTED]');
    expect(redacted.nested.cookie).toBe('[REDACTED]');

    const compressedRes = await ctxA.ownerAgent
      .get('/api/products')
      .set('Accept-Encoding', 'gzip');
    expect(compressedRes.status).toBe(200);
    expect(compressedRes.headers['x-request-id']).toBeTruthy();
    expect(compressedRes.headers['content-encoding']).toBe('gzip');
  });

  it('verifies Supabase Bearer JWTs, enforces onboarding, preserves tenant isolation, and binds DB RBAC', async () => {
    const verifySpy = jest.spyOn(supabaseAuth, 'verifySupabaseAccessToken');

    try {
      // 1. Invalid Supabase Bearer token is rejected with 401
      verifySpy.mockResolvedValueOnce(null);
      const invalidRes = await request(app)
        .get('/api/products')
        .set('Authorization', 'Bearer invalid-supabase-jwt');
      expect(invalidRes.status).toBe(401);

      verifySpy.mockResolvedValueOnce(null);
      const invalidOnboard = await request(app)
        .post('/api/auth/supabase/onboard')
        .set('Authorization', 'Bearer invalid-supabase-jwt')
        .send({ name: 'Test', shopName: 'Shop', mobile: '9822001122' });
      expect(invalidOnboard.status).toBe(401);

      // 2. Verified Supabase user without a shop receives 403 SHOP_ONBOARDING_REQUIRED
      const supaIdentity = { sub: '00000000-0000-4000-8000-000000000001', email: 'supaowner@kirana.in' };
      verifySpy.mockResolvedValue(supaIdentity);

      const preOnboardRes = await request(app)
        .get('/api/products')
        .set('Authorization', 'Bearer valid-supabase-jwt');
      expect(preOnboardRes.status).toBe(403);
      expect(preOnboardRes.body.code).toBe('SHOP_ONBOARDING_REQUIRED');

      // 3. First-time shop onboarding creates Store + OWNER User
      const onboardRes = await request(app)
        .post('/api/auth/supabase/onboard')
        .set('Authorization', 'Bearer valid-supabase-jwt')
        .send({
          name: 'Suresh Kulkarni',
          shopName: 'Kulkarni General Store',
          mobile: '9822110099',
          city: 'Satara'
        });
      expect(onboardRes.status).toBe(201);
      expect(onboardRes.body.data.user.role).toBe('OWNER');
      expect(onboardRes.body.data.store.name).toBe('Kulkarni General Store');

      // 4. Repeat onboarding call is idempotent and returns existing store
      const repeatOnboard = await request(app)
        .post('/api/auth/supabase/onboard')
        .set('Authorization', 'Bearer valid-supabase-jwt')
        .send({
          name: 'Different Name',
          shopName: 'Different Shop',
          mobile: '9999999999'
        });
      expect(repeatOnboard.status).toBe(200);
      expect(repeatOnboard.body.data.store._id).toBe(onboardRes.body.data.store._id);

      // 5. Verified Supabase owner accesses own tenant and cannot see or touch Tenant A records
      const supaMe = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer valid-supabase-jwt');
      expect(supaMe.status).toBe(200);
      expect(supaMe.body.data.user.email).toBe('supaowner@kirana.in');

      const supaProds = await request(app)
        .get('/api/products')
        .set('Authorization', 'Bearer valid-supabase-jwt');
      expect(supaProds.status).toBe(200);
      expect(supaProds.body.data.products.length).toBe(0);

      const tenantAProds = await ctxA.ownerAgent.get('/api/products');
      const prodAId = tenantAProds.body.data.products[0]._id;
      const idorRes = await request(app)
        .put(`/api/products/${prodAId}`)
        .set('Authorization', 'Bearer valid-supabase-jwt')
        .send({ sellingPrice: 1 });
      expect(idorRes.status).toBe(404);

      // 6. Pre-created Cashier staff linked via Supabase keeps DB CASHIER role (never escalated)
      verifySpy.mockResolvedValue({
        sub: '00000000-0000-4000-8000-000000000002',
        email: ctxA.cashierEmail
      });
      const staffMe = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer cashier-supabase-jwt');
      expect(staffMe.status).toBe(200);
      expect(staffMe.body.data.user.role).toBe('CASHIER');
      expect(staffMe.body.data.user.storeId).toBe(ctxA.storeId);

      const staffForbidden = await request(app)
        .post('/api/products')
        .set('Authorization', 'Bearer cashier-supabase-jwt')
        .send({
          name: 'Blocked',
          sku: 'BLK-1',
          category: 'General',
          unit: 'pcs',
          costPrice: 1,
          sellingPrice: 2,
          mrp: 2,
          gstRate: 0,
          stock: 1,
          minStock: 1
        });
      expect(staffForbidden.status).toBe(403);
    } finally {
      verifySpy.mockRestore();
    }
  });

  it('generates valid multi-sheet XLSX + CSV backups with RBAC, path-traversal guard, and formula-injection protection', async () => {
    // Formula injection neutralization check
    expect(formatCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(formatCsvCell('+SUM(A1:A5)')).toBe("'+SUM(A1:A5)");
    expect(formatCsvCell('@HYPERLINK("http://evil")')).toContain("'@HYPERLINK");

    // Cashier cannot access or download backups
    const cashierStatus = await ctxA.cashierAgent.get('/api/backups/status');
    const cashierRun = await ctxA.cashierAgent.post('/api/backups/run');
    expect(cashierStatus.status).toBe(403);
    expect(cashierRun.status).toBe(403);

    // Owner triggers full XLSX + CSV backup
    const runRes = await ctxA.ownerAgent.post('/api/backups/run');
    expect(runRes.status).toBe(200);
    expect(runRes.body.data.counts.products).toBeGreaterThanOrEqual(8);
    expect(runRes.body.data.snapshots.length).toBeGreaterThanOrEqual(1);

    // Download master Excel (.xlsx) and verify ZIP/OOXML magic header (PK\x03\x04)
    const xlsxRes = await ctxA.ownerAgent
      .get('/api/backups/download/xlsx')
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers['content-type']).toContain('spreadsheetml.sheet');
    expect(Buffer.isBuffer(xlsxRes.body)).toBe(true);
    expect(xlsxRes.body.subarray(0, 4).toString('hex')).toBe('504b0304');

    // Download individual CSV and ZIP bundle
    const csvRes = await ctxA.ownerAgent.get('/api/backups/download/csv/products');
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('Aashirvaad Shudh Chakki Atta 10kg');

    const zipRes = await ctxA.ownerAgent
      .get('/api/backups/download/csv-bundle')
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(zipRes.status).toBe(200);
    expect(zipRes.body.subarray(0, 4).toString('hex')).toBe('504b0304');

    // Invalid / traversal entity is rejected
    const badEntity = await ctxA.ownerAgent.get('/api/backups/download/csv/not_allowed');
    expect(badEntity.status).toBe(400);

    // Clean up test store backup directory
    fs.rmSync(getStoreBackupDirs(ctxA.storeId).base, { recursive: true, force: true });
  });
});

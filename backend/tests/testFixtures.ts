import request from 'supertest';
import app from '../src/app';

export interface TestShopContext {
  ownerAgent: ReturnType<typeof request.agent>;
  cashierAgent: ReturnType<typeof request.agent>;
  ownerEmail: string;
  cashierEmail: string;
  storeId: string;
  products: Record<string, any>;
  customer: any;
  supplier: any;
  sale: any;
  expense: any;
}

/**
 * Registers an isolated shop and creates minimal baseline records through the
 * real REST API — strictly for automated tests (no production seed data).
 */
export async function bootstrapTestShop(prefix = 'shop'): Promise<TestShopContext> {
  const ownerAgent = request.agent(app);
  const cashierAgent = request.agent(app);
  const ownerEmail = `${prefix}.owner@testshop.local`;
  const cashierEmail = `${prefix}.cashier@testshop.local`;

  const reg = await ownerAgent.post('/api/auth/register').send({
    name: 'Test Owner',
    shopName: 'Test Retail Store',
    mobile: '9800000001',
    city: 'Mumbai',
    email: ownerEmail,
    password: 'OwnerPass@123'
  });
  if (reg.status !== 201) {
    throw new Error(`Failed to register test shop: ${reg.status} ${JSON.stringify(reg.body)}`);
  }

  // Configure UPI and upgrade test shop to PRO so multi-product test flows run smoothly
  await ownerAgent.put('/api/store').send({
    upiId: 'teststore@okicici',
    upiName: 'Test Retail Store'
  });
  await ownerAgent.post('/api/subscriptions/activate').send({ planId: 'PRO', cycle: 'MONTHLY' });

  // Create a CASHIER account and sign it in
  await ownerAgent.post('/api/auth/staff').send({
    name: 'Test Cashier',
    email: cashierEmail,
    password: 'CashierPass@123',
    role: 'CASHIER'
  });
  const cashierLogin = await cashierAgent
    .post('/api/auth/login')
    .send({ email: cashierEmail, password: 'CashierPass@123' });
  if (cashierLogin.status !== 200) {
    throw new Error(`Failed to login test cashier: ${cashierLogin.status}`);
  }

  const supRes = await ownerAgent.post('/api/suppliers').send({
    name: 'Test Wholesale Agency',
    contactPerson: 'Rajesh',
    mobile: '9800000099'
  });
  const supplier = supRes.body.data;

  const catalog = [
    { name: 'Aashirvaad Shudh Chakki Atta 10kg', sku: 'ATT-10K', barcode: '8901725111011', category: 'Grains & Cereals', unit: 'bag', costPrice: 385, sellingPrice: 430, mrp: 455, gstRate: 5, stock: 34, minStock: 10 },
    { name: 'Fortune Sunlite Sunflower Oil 1L', sku: 'OIL-1L', barcode: '8906007280014', category: 'Oils & Ghee', unit: 'pkt', costPrice: 118, sellingPrice: 138, mrp: 148, gstRate: 5, stock: 48, minStock: 15 },
    { name: 'Tata Salt Iodised 1kg', sku: 'SLT-1K', barcode: '8904043901015', category: 'Spices & Masalas', unit: 'pkt', costPrice: 22, sellingPrice: 28, mrp: 28, gstRate: 0, stock: 96, minStock: 25 },
    { name: 'India Gate Basmati Rice 5kg', sku: 'RIC-5K', barcode: '8901526205011', category: 'Grains & Cereals', unit: 'bag', costPrice: 430, sellingPrice: 510, mrp: 545, gstRate: 5, stock: 22, minStock: 8 },
    { name: 'Maggi Masala Noodles 280g', sku: 'MAG-280', barcode: '8901058852330', category: 'Snacks & Beverages', unit: 'pkt', costPrice: 47, sellingPrice: 56, mrp: 60, gstRate: 12, stock: 72, minStock: 20 },
    { name: 'Amul Pasteurised Butter 500g', sku: 'BTR-500', barcode: '8901262010054', category: 'Dairy & Bakery', unit: 'box', costPrice: 248, sellingPrice: 280, mrp: 290, gstRate: 12, stock: 18, minStock: 10 },
    { name: 'Everest Haldi Powder 200g', sku: 'EVR-200', barcode: '8901786111026', category: 'Spices & Masalas', unit: 'pkt', costPrice: 54, sellingPrice: 68, mrp: 72, gstRate: 5, stock: 3, minStock: 12 },
    { name: 'Gowardhan Pure Cow Ghee 1L', sku: 'GHE-1L', barcode: '8906001020012', category: 'Oils & Ghee', unit: 'box', costPrice: 590, sellingPrice: 665, mrp: 695, gstRate: 12, stock: 0, minStock: 6 }
  ];

  const products: Record<string, any> = {};
  for (const item of catalog) {
    const res = await ownerAgent
      .post('/api/products')
      .send({ ...item, supplierId: supplier._id });
    products[item.sku] = res.body.data;
  }

  const custRes = await ownerAgent.post('/api/customers').send({
    name: 'Amit Sharma',
    mobile: '9822012345',
    address: 'Lane 1',
    creditLimit: 10000
  });
  const customer = custRes.body.data;

  // Create one Udhaar bill and one expense so analytics/queue/history start populated for tests
  const saleRes = await ownerAgent.post('/api/sales').send({
    items: [
      { productId: products['ATT-10K']._id, quantity: 1 },
      { productId: products['MAG-280']._id, quantity: 2 }
    ],
    paymentMode: 'UDHAAR',
    customerId: customer._id
  });
  const sale = saleRes.body.data.sale;

  const expRes = await ownerAgent.post('/api/expenses').send({
    category: 'Electricity',
    title: 'Shop power bill',
    amount: 1200,
    paymentMode: 'CASH'
  });
  const expense = expRes.body.data;

  return {
    ownerAgent,
    cashierAgent,
    ownerEmail,
    cashierEmail,
    storeId: reg.body.data.user.storeId,
    products,
    customer,
    supplier,
    sale,
    expense
  };
}

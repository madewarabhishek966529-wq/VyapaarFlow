import bcrypt from 'bcryptjs';
import { calculateBillTotals } from '@vyapaarflow/shared';
import { ENV } from '../config/env';
import {
  User,
  Store,
  Product,
  StockMovement,
  Customer,
  UdhaarEntry,
  Sale,
  Supplier,
  SupplierTransaction,
  Expense
} from '../models';
import { logger } from './logger';

let seedPromise: Promise<string> | null = null;

function daysAgo(days: number, hoursOffset = 0): Date {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(Math.max(9, Math.min(20, 11 + hoursOffset)), 15, 0, 0);
  return d;
}

export async function ensureSeededStore(): Promise<string> {
  const existing = await Store.findOne().sort({ createdAt: 1 }).select('_id').lean();
  if (existing) {
    // Ensure demo accounts exist if upgrading from an older unauthenticated DB
    const userCount = await User.countDocuments({ storeId: existing._id });
    if (userCount === 0) {
      await seedDemoUsers(existing._id.toString());
    }
    return existing._id.toString();
  }

  if (!seedPromise) {
    seedPromise = seedFreshStore().finally(() => {
      seedPromise = null;
    });
  }
  return seedPromise;
}

async function seedDemoUsers(storeId: string): Promise<string> {
  const [ownerHash, staffHash] = await Promise.all([
    bcrypt.hash('Demo@1234', ENV.bcryptRounds),
    bcrypt.hash('Staff@1234', ENV.bcryptRounds)
  ]);

  const owner = await User.create({
    name: 'Ramesh Deshmukh',
    email: 'ramesh@ganeshkirana.in',
    passwordHash: ownerHash,
    role: 'OWNER',
    storeId,
    isActive: true
  });

  await User.create({
    name: 'Santosh Yadav',
    email: 'staff@ganeshkirana.in',
    passwordHash: staffHash,
    role: 'CASHIER',
    storeId,
    isActive: true
  });

  await Store.findByIdAndUpdate(storeId, { $set: { ownerId: owner._id } });
  return owner._id.toString();
}

export async function seedFreshStore(): Promise<string> {
  const existing = await Store.findOne().sort({ createdAt: 1 }).select('_id').lean();
  if (existing) return existing._id.toString();

  const store = await Store.create({
    name: 'Shree Ganesh Kirana & General',
    ownerName: 'Ramesh Deshmukh',
    mobile: '9822011223',
    email: 'ramesh@ganeshkirana.in',
    address: 'Shop 4, Paud Road, Kothrud',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411038',
    gstin: '27AABCG4821M1Z5',
    upiId: 'ganeshkirana@okicici',
    upiName: 'Shree Ganesh Kirana',
    invoicePrefix: 'VF-',
    nextInvoiceNumber: 1009,
    footerNote: 'Goods once sold will be exchanged within 3 days with bill.',
    language: 'en',
    subscription: {
      planId: 'PRO',
      cycle: 'MONTHLY',
      status: 'ACTIVE',
      activatedAt: daysAgo(12),
      renewsAt: new Date(Date.now() + 18 * 86400_000),
      history: [
        {
          planId: 'PRO',
          cycle: 'MONTHLY',
          amount: 199,
          activatedAt: daysAgo(12),
          reference: 'SUB-2026-1001'
        }
      ]
    }
  });

  const storeId = store._id;
  await seedDemoUsers(storeId.toString());

  const [supMetro, supKolhapur, supSahyadri] = await Supplier.insertMany([
    {
      storeId,
      name: 'Pune Metro FMCG Distributors',
      contactPerson: 'Kailash Agarwal',
      mobile: '9822199887',
      gstin: '27AAGCP8902Q1Z3',
      address: 'Market Yard, Gate 3, Pune',
      totalPurchased: 64200,
      totalPaid: 51700,
      payableBalance: 12500
    },
    {
      storeId,
      name: 'Kolhapur Agro Grains & Oils',
      contactPerson: 'Sanjay Patil',
      mobile: '9822344556',
      gstin: '27BBCDP4501R1Z8',
      address: 'Laxmipuri Grain Market, Kolhapur',
      totalPurchased: 48500,
      totalPaid: 42000,
      payableBalance: 6500
    },
    {
      storeId,
      name: 'Sahyadri Dairy & Cold Chain',
      contactPerson: 'Prakash Shinde',
      mobile: '9765112233',
      gstin: '27CCDSA2109K1Z2',
      address: 'Katraj Dairy Road, Pune',
      totalPurchased: 22000,
      totalPaid: 22000,
      payableBalance: 0
    }
  ]);

  const catalog = [
    { name: 'Aashirvaad Shudh Chakki Atta 10kg', sku: 'ATT-10K', barcode: '8901725111011', category: 'Grains & Cereals', unit: 'bag', costPrice: 385, sellingPrice: 430, mrp: 455, gstRate: 5, stock: 34, minStock: 10, supplierId: supKolhapur._id, supplierName: supKolhapur.name },
    { name: 'Fortune Sunlite Sunflower Oil 1L', sku: 'OIL-1L', barcode: '8906007280014', category: 'Oils & Ghee', unit: 'pkt', costPrice: 118, sellingPrice: 138, mrp: 148, gstRate: 5, stock: 48, minStock: 15, supplierId: supKolhapur._id, supplierName: supKolhapur.name },
    { name: 'Tata Salt Iodised 1kg', sku: 'SLT-1K', barcode: '8904043901015', category: 'Spices & Masalas', unit: 'pkt', costPrice: 22, sellingPrice: 28, mrp: 28, gstRate: 0, stock: 96, minStock: 25, supplierId: supMetro._id, supplierName: supMetro.name },
    { name: 'India Gate Basmati Rice 5kg', sku: 'RIC-5K', barcode: '8901526205011', category: 'Grains & Cereals', unit: 'bag', costPrice: 430, sellingPrice: 510, mrp: 545, gstRate: 5, stock: 22, minStock: 8, supplierId: supKolhapur._id, supplierName: supKolhapur.name },
    { name: 'Maggi Masala Noodles 280g', sku: 'MAG-280', barcode: '8901058852330', category: 'Snacks & Beverages', unit: 'pkt', costPrice: 47, sellingPrice: 56, mrp: 60, gstRate: 12, stock: 72, minStock: 20, supplierId: supMetro._id, supplierName: supMetro.name },
    { name: 'Amul Pasteurised Butter 500g', sku: 'BTR-500', barcode: '8901262010054', category: 'Dairy & Bakery', unit: 'box', costPrice: 248, sellingPrice: 280, mrp: 290, gstRate: 12, stock: 18, minStock: 10, supplierId: supSahyadri._id, supplierName: supSahyadri.name },
    { name: 'Parle-G Gold Biscuits 800g', sku: 'PRL-800', barcode: '8901719101032', category: 'Snacks & Beverages', unit: 'pkt', costPrice: 66, sellingPrice: 78, mrp: 82, gstRate: 18, stock: 42, minStock: 12, supplierId: supMetro._id, supplierName: supMetro.name },
    { name: 'Surf Excel Easy Wash 1kg', sku: 'SRF-1K', barcode: '8901030385924', category: 'Household & Cleaning', unit: 'pkt', costPrice: 122, sellingPrice: 145, mrp: 155, gstRate: 18, stock: 29, minStock: 10, supplierId: supMetro._id, supplierName: supMetro.name },
    { name: 'Colgate Strong Teeth 200g', sku: 'CLG-200', barcode: '8901314010544', category: 'Personal Care', unit: 'pcs', costPrice: 94, sellingPrice: 118, mrp: 125, gstRate: 18, stock: 26, minStock: 10, supplierId: supMetro._id, supplierName: supMetro.name },
    { name: 'Everest Haldi Powder 200g', sku: 'EVR-200', barcode: '8901786111026', category: 'Spices & Masalas', unit: 'pkt', costPrice: 54, sellingPrice: 68, mrp: 72, gstRate: 5, stock: 4, minStock: 12, supplierId: supMetro._id, supplierName: supMetro.name },
    { name: 'Tata Tea Agni Leaf 1kg', sku: 'TEA-1K', barcode: '8901030012059', category: 'Snacks & Beverages', unit: 'pkt', costPrice: 365, sellingPrice: 430, mrp: 460, gstRate: 5, stock: 20, minStock: 8, supplierId: supMetro._id, supplierName: supMetro.name },
    { name: 'MDH Deggi Mirch 100g', sku: 'MDH-100', barcode: '8901282100018', category: 'Spices & Masalas', unit: 'box', costPrice: 78, sellingPrice: 94, mrp: 98, gstRate: 5, stock: 3, minStock: 10, supplierId: supMetro._id, supplierName: supMetro.name },
    { name: 'Gowardhan Pure Cow Ghee 1L', sku: 'GHE-1L', barcode: '8906001020012', category: 'Oils & Ghee', unit: 'box', costPrice: 590, sellingPrice: 665, mrp: 695, gstRate: 12, stock: 0, minStock: 6, supplierId: supSahyadri._id, supplierName: supSahyadri.name },
    { name: 'Haldiram Nagpur Bhujia 400g', sku: 'HLD-400', barcode: '8904063200142', category: 'Snacks & Beverages', unit: 'pkt', costPrice: 96, sellingPrice: 118, mrp: 125, gstRate: 12, stock: 31, minStock: 10, supplierId: supMetro._id, supplierName: supMetro.name }
  ];

  const products = await Product.insertMany(catalog.map((p) => ({ ...p, storeId, isActive: true })));

  await StockMovement.insertMany(
    products.map((p) => ({
      storeId,
      productId: p._id,
      productName: p.name,
      type: 'OPENING',
      qtyDelta: p.stock,
      stockAfter: p.stock,
      note: 'Opening shelf inventory',
      createdAt: daysAgo(10)
    }))
  );

  const [cAmit, cSunita, cPradeep, cMeera] = await Customer.insertMany([
    {
      storeId,
      name: 'Amit Sharma',
      mobile: '9822012345',
      address: 'B-402, Mayur Colony, Kothrud',
      creditLimit: 10000,
      totalPurchased: 9840,
      udhaarBalance: 1650,
      notes: 'Monthly household kirana, settles on 5th'
    },
    {
      storeId,
      name: 'Sunita Kulkarni',
      mobile: '9822054321',
      address: 'Flat 12, Swapnashilp Society',
      creditLimit: 6000,
      totalPurchased: 6420,
      udhaarBalance: 920,
      notes: 'Weekly groceries on khata'
    },
    {
      storeId,
      name: 'Pradeep Joshi',
      mobile: '9850123490',
      address: 'Lane 3, Dahanukar Colony',
      creditLimit: 8000,
      totalPurchased: 4180,
      udhaarBalance: 480,
      notes: 'Evening dairy & snacks pickup'
    },
    {
      storeId,
      name: 'Meera Sawant',
      mobile: '9822098765',
      address: 'Rambaug Colony, Paud Road',
      creditLimit: 5000,
      totalPurchased: 3650,
      udhaarBalance: 0
    }
  ]);

  await UdhaarEntry.insertMany([
    { storeId, customerId: cAmit._id, type: 'CREDIT', amount: 2650, balanceAfter: 2650, invoiceNumber: 'VF-0994', note: 'Monthly ration bill', createdAt: daysAgo(9) },
    { storeId, customerId: cAmit._id, type: 'PAYMENT', amount: 1000, balanceAfter: 1650, paymentMode: 'UPI', note: 'Part payment via GPay', createdAt: daysAgo(4) },
    { storeId, customerId: cSunita._id, type: 'CREDIT', amount: 1920, balanceAfter: 1920, invoiceNumber: 'VF-0998', note: 'Weekly grocery khata', createdAt: daysAgo(7) },
    { storeId, customerId: cSunita._id, type: 'PAYMENT', amount: 1000, balanceAfter: 920, paymentMode: 'CASH', note: 'Cash received at counter', createdAt: daysAgo(2) },
    { storeId, customerId: cPradeep._id, type: 'CREDIT', amount: 480, balanceAfter: 480, invoiceNumber: 'VF-1004', note: 'Oil & atta credit', createdAt: daysAgo(3) }
  ]);

  await SupplierTransaction.insertMany([
    {
      storeId,
      supplierId: supMetro._id,
      type: 'PURCHASE',
      invoiceNo: 'PM-8841',
      items: [
        { productId: products[4]._id, productName: products[4].name, unit: 'pkt', quantity: 50, purchasePrice: 47, lineTotal: 2350 },
        { productId: products[7]._id, productName: products[7].name, unit: 'pkt', quantity: 30, purchasePrice: 122, lineTotal: 3660 },
        { productId: products[10]._id, productName: products[10].name, unit: 'pkt', quantity: 20, purchasePrice: 365, lineTotal: 7300 }
      ],
      totalAmount: 13310,
      paidAmount: 5810,
      balanceAfter: 12500,
      paymentMode: 'BANK_TRANSFER',
      note: 'Restock FMCG batch',
      createdAt: daysAgo(6)
    },
    {
      storeId,
      supplierId: supMetro._id,
      type: 'PAYMENT',
      invoiceNo: 'PAY-402',
      items: [],
      totalAmount: 0,
      paidAmount: 5000,
      balanceAfter: 12500,
      paymentMode: 'UPI',
      note: 'Weekly settlement',
      createdAt: daysAgo(2)
    },
    {
      storeId,
      supplierId: supKolhapur._id,
      type: 'PURCHASE',
      invoiceNo: 'KA-3120',
      items: [
        { productId: products[0]._id, productName: products[0].name, unit: 'bag', quantity: 25, purchasePrice: 385, lineTotal: 9625 },
        { productId: products[3]._id, productName: products[3].name, unit: 'bag', quantity: 15, purchasePrice: 430, lineTotal: 6450 }
      ],
      totalAmount: 16075,
      paidAmount: 9575,
      balanceAfter: 6500,
      paymentMode: 'BANK_TRANSFER',
      note: 'Grains monthly delivery',
      createdAt: daysAgo(4)
    }
  ]);

  const buildSeedSale = (
    inv: string,
    lines: { idx: number; qty: number }[],
    paymentMode: 'CASH' | 'UPI' | 'CARD' | 'UDHAAR' | 'SPLIT',
    dayOffset: number,
    hourOffset: number,
    customer?: typeof cAmit,
    customPaid?: number
  ) => {
    const calc = calculateBillTotals(
      lines.map(({ idx, qty }) => ({
        productId: products[idx]._id.toString(),
        productName: products[idx].name,
        sku: products[idx].sku,
        unit: products[idx].unit,
        quantity: qty,
        costPrice: products[idx].costPrice,
        unitPrice: products[idx].sellingPrice,
        mrp: products[idx].mrp,
        gstRate: products[idx].gstRate
      }))
    );
    const paidAmount =
      customPaid !== undefined
        ? customPaid
        : paymentMode === 'UDHAAR'
          ? 0
          : calc.grandTotal;
    const udhaarAmount = Math.max(0, calc.grandTotal - paidAmount);
    return {
      storeId,
      invoiceNumber: inv,
      ...calc,
      paymentMode,
      splitPaidMethod: 'CASH',
      paidAmount,
      udhaarAmount,
      customerId: customer?._id,
      customerName: customer?.name || 'Walk-in Customer',
      customerMobile: customer?.mobile || '',
      status: 'COMPLETED',
      createdAt: daysAgo(dayOffset, hourOffset)
    };
  };

  await Sale.insertMany([
    buildSeedSale('VF-1001', [{ idx: 0, qty: 2 }, { idx: 1, qty: 3 }, { idx: 2, qty: 2 }], 'CASH', 6, 0, cMeera),
    buildSeedSale('VF-1002', [{ idx: 3, qty: 2 }, { idx: 10, qty: 1 }, { idx: 6, qty: 2 }], 'UPI', 5, 2),
    buildSeedSale('VF-1003', [{ idx: 5, qty: 2 }, { idx: 4, qty: 5 }, { idx: 7, qty: 2 }], 'CASH', 4, 1),
    buildSeedSale('VF-1004', [{ idx: 0, qty: 1 }, { idx: 1, qty: 2 }, { idx: 8, qty: 1 }], 'SPLIT', 3, 3, cPradeep, 344),
    buildSeedSale('VF-1005', [{ idx: 3, qty: 1 }, { idx: 10, qty: 2 }, { idx: 13, qty: 2 }], 'UPI', 2, 1, cMeera),
    buildSeedSale('VF-1006', [{ idx: 0, qty: 2 }, { idx: 5, qty: 1 }, { idx: 7, qty: 2 }, { idx: 9, qty: 2 }], 'CARD', 1, 2),
    buildSeedSale('VF-1007', [{ idx: 1, qty: 3 }, { idx: 4, qty: 4 }, { idx: 6, qty: 2 }, { idx: 2, qty: 3 }], 'UPI', 0, -1, cAmit),
    buildSeedSale('VF-1008', [{ idx: 0, qty: 1 }, { idx: 3, qty: 1 }, { idx: 13, qty: 2 }], 'CASH', 0, 1)
  ]);

  await Expense.insertMany([
    { storeId, category: 'Electricity', title: 'MSEDCL Shop Power Bill', amount: 1850, paymentMode: 'UPI', date: daysAgo(5), note: 'Commercial meter' },
    { storeId, category: 'Transport', title: 'Market Yard Tempo Delivery', amount: 650, paymentMode: 'CASH', date: daysAgo(4), note: 'Atta & rice unloading' },
    { storeId, category: 'Packaging', title: 'Carry Bags & Thermal Rolls', amount: 420, paymentMode: 'CASH', date: daysAgo(2), note: '58mm rolls + paper bags' },
    { storeId, category: 'Salary', title: 'Counter Helper Weekly Advance', amount: 1500, paymentMode: 'CASH', date: daysAgo(1), note: 'Santosh advance' }
  ]);

  logger.info('Initialized Shree Ganesh Kirana & General demo store with owner & staff accounts');
  return storeId.toString();
}

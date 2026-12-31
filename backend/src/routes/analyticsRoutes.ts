import { Router } from 'express';
import {
  expenseSchema,
  gallaCloseSchema,
  GST_SLABS,
  LANGUAGES,
  type AppLanguage
} from '@vyapaarflow/shared';
import {
  Customer,
  Expense,
  GallaClosing,
  Product,
  Sale,
  Store,
  Supplier,
  SupplierTransaction,
  UdhaarEntry,
  isValidObjectId
} from '../models';
import { requireRoles } from '../middleware/auth';
import { expensiveRateLimiter } from '../middleware/rateLimit';
import { buildSupplierWhatsAppPO } from '../services/billing';

const router = Router();

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDateRange(query: Record<string, any>): { from: Date; to: Date } {
  const now = new Date();
  let to: Date;
  if (query.to !== undefined && String(query.to).trim() !== '') {
    const rawTo = String(query.to).trim();
    if (!ISO_DATE_RE.test(rawTo)) {
      throw Object.assign(new Error('Invalid "to" date format. Expected YYYY-MM-DD.'), {
        statusCode: 400
      });
    }
    to = new Date(`${rawTo}T23:59:59.999`);
    if (Number.isNaN(to.getTime())) {
      throw Object.assign(new Error('Invalid "to" calendar date.'), { statusCode: 400 });
    }
  } else {
    to = now;
  }

  let from: Date;
  if (query.from !== undefined && String(query.from).trim() !== '') {
    const rawFrom = String(query.from).trim();
    if (!ISO_DATE_RE.test(rawFrom)) {
      throw Object.assign(new Error('Invalid "from" date format. Expected YYYY-MM-DD.'), {
        statusCode: 400
      });
    }
    from = new Date(`${rawFrom}T00:00:00.000`);
    if (Number.isNaN(from.getTime())) {
      throw Object.assign(new Error('Invalid "from" calendar date.'), { statusCode: 400 });
    }
  } else {
    const days = Math.min(365, Math.max(1, Number(query.days) || 30));
    from = new Date(to);
    from.setDate(from.getDate() - (days - 1));
    from.setHours(0, 0, 0, 0);
  }

  if (from > to) {
    throw Object.assign(new Error('"from" date must be before or equal to "to" date.'), {
      statusCode: 400
    });
  }

  return { from, to };
}

function toIsoDay(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

router.get('/analytics/overview', async (req, res, next) => {
  try {
    const { from, to } = parseDateRange(req.query);
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const [sales, expenses, products, customers, suppliers, recentSales] = await Promise.all([
      Sale.find({
        storeId: req.storeId,
        status: 'COMPLETED',
        createdAt: { $gte: from, $lte: to }
      })
        .select('grandTotal cogsTotal paymentMode items createdAt')
        .sort({ createdAt: 1 })
        .lean(),
      Expense.find({
        storeId: req.storeId,
        date: { $gte: from, $lte: to }
      })
        .select('amount')
        .lean(),
      Product.find({ storeId: req.storeId, isActive: true })
        .select('_id name sku unit stock minStock costPrice sellingPrice mrp gstRate category')
        .lean(),
      Customer.find({ storeId: req.storeId }).select('udhaarBalance').lean(),
      Supplier.find({ storeId: req.storeId }).select('payableBalance').lean(),
      Sale.find({ storeId: req.storeId }).sort({ createdAt: -1 }).limit(8).lean()
    ]);

    const todaySalesList = sales.filter((s) => new Date(s.createdAt) >= todayStart);
    const todaySales = todaySalesList.reduce((acc, s) => acc + s.grandTotal, 0);
    const todayBills = todaySalesList.length;

    const periodRevenue = sales.reduce((acc, s) => acc + s.grandTotal, 0);
    const periodCogs = sales.reduce((acc, s) => acc + (s.cogsTotal || 0), 0);
    const grossProfit = Math.round((periodRevenue - periodCogs) * 100) / 100;
    const periodExpenses = expenses.reduce((acc, e) => acc + e.amount, 0);
    const netProfit = Math.round((grossProfit - periodExpenses) * 100) / 100;
    const profitMarginPercent =
      periodRevenue > 0 ? Math.round((netProfit / periodRevenue) * 1000) / 10 : 0;

    const dayBuckets = new Map<string, { sales: number; profit: number; bills: number }>();
    const cursor = new Date(from);
    cursor.setHours(0, 0, 0, 0);
    const endDay = new Date(to);
    endDay.setHours(0, 0, 0, 0);
    let safetyDays = 0;
    while (cursor <= endDay && safetyDays < 366) {
      dayBuckets.set(toIsoDay(cursor), { sales: 0, profit: 0, bills: 0 });
      cursor.setDate(cursor.getDate() + 1);
      safetyDays += 1;
    }

    const paymentMap = new Map<string, { amount: number; count: number }>();
    const gstMap = new Map<number, { taxableValue: number; totalTax: number; grossValue: number }>();
    for (const slab of GST_SLABS) {
      gstMap.set(slab, { taxableValue: 0, totalTax: 0, grossValue: 0 });
    }
    const productStats = new Map<string, { quantity: number; revenue: number }>();

    for (const s of sales) {
      const key = toIsoDay(new Date(s.createdAt));
      const bucket = dayBuckets.get(key);
      if (bucket) {
        bucket.sales = Math.round((bucket.sales + s.grandTotal) * 100) / 100;
        bucket.profit =
          Math.round((bucket.profit + (s.grandTotal - (s.cogsTotal || 0))) * 100) / 100;
        bucket.bills += 1;
      }

      const pm = paymentMap.get(s.paymentMode) || { amount: 0, count: 0 };
      pm.amount = Math.round((pm.amount + s.grandTotal) * 100) / 100;
      pm.count += 1;
      paymentMap.set(s.paymentMode, pm);

      for (const item of s.items) {
        const slab = gstMap.get(item.gstRate) || { taxableValue: 0, totalTax: 0, grossValue: 0 };
        slab.taxableValue = Math.round((slab.taxableValue + item.taxableValue) * 100) / 100;
        slab.totalTax = Math.round((slab.totalTax + item.gstAmount) * 100) / 100;
        slab.grossValue = Math.round((slab.grossValue + item.lineTotal) * 100) / 100;
        gstMap.set(item.gstRate, slab);

        const ps = productStats.get(item.productName) || { quantity: 0, revenue: 0 };
        ps.quantity += item.quantity;
        ps.revenue = Math.round((ps.revenue + item.lineTotal) * 100) / 100;
        productStats.set(item.productName, ps);
      }
    }

    const dailySeries = Array.from(dayBuckets.entries()).map(([date, vals]) => ({
      date,
      ...vals
    }));

    const paymentBreakdown = Array.from(paymentMap.entries())
      .map(([mode, vals]) => ({ mode, ...vals }))
      .sort((a, b) => b.amount - a.amount);

    const gstSummary = Array.from(gstMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([gstRate, vals]) => ({
        gstRate,
        taxableValue: vals.taxableValue,
        cgst: Math.round((vals.totalTax / 2) * 100) / 100,
        sgst: Math.round((vals.totalTax / 2) * 100) / 100,
        totalTax: vals.totalTax,
        grossValue: vals.grossValue
      }));

    const lowStockProducts = products
      .filter((p) => p.stock <= p.minStock)
      .sort((a, b) => a.stock - b.stock);

    const topProducts = Array.from(productStats.entries())
      .map(([productName, vals]) => ({ productName, ...vals }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);

    res.json({
      success: true,
      data: {
        todaySales: Math.round(todaySales * 100) / 100,
        todayBills,
        periodRevenue: Math.round(periodRevenue * 100) / 100,
        periodBills: sales.length,
        periodCogs: Math.round(periodCogs * 100) / 100,
        grossProfit,
        periodExpenses: Math.round(periodExpenses * 100) / 100,
        netProfit,
        profitMarginPercent,
        totalUdhaarDue:
          Math.round(customers.reduce((s, c) => s + (c.udhaarBalance || 0), 0) * 100) / 100,
        udhaarCustomerCount: customers.filter((c) => c.udhaarBalance > 0).length,
        totalSupplierPayable:
          Math.round(suppliers.reduce((s, sup) => s + (sup.payableBalance || 0), 0) * 100) / 100,
        lowStockCount: lowStockProducts.length,
        outOfStockCount: products.filter((p) => p.stock === 0).length,
        totalProducts: products.length,
        dailySeries,
        paymentBreakdown,
        gstSummary,
        lowStockProducts,
        topProducts,
        recentSales
      }
    });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/export-csv', expensiveRateLimiter, async (req, res, next) => {
  try {
    const { from, to } = parseDateRange(req.query);
    const sales = await Sale.find({
      storeId: req.storeId,
      createdAt: { $gte: from, $lte: to }
    })
      .select(
        'invoiceNumber createdAt customerName status paymentMode subtotal billDiscountAmount gstTotal grandTotal paidAmount udhaarAmount cogsTotal'
      )
      .sort({ createdAt: -1 })
      .limit(5000)
      .lean();

    const header = [
      'Invoice',
      'Date',
      'Customer',
      'Status',
      'Payment Mode',
      'Subtotal',
      'Discount',
      'GST',
      'Grand Total',
      'Paid',
      'Udhaar',
      'COGS',
      'Gross Profit'
    ];

    const lines = [
      header.map(escapeCsvCell).join(','),
      ...sales.map((s) =>
        [
          s.invoiceNumber,
          new Date(s.createdAt).toISOString().slice(0, 10),
          s.customerName,
          s.status,
          s.paymentMode,
          s.subtotal,
          s.billDiscountAmount,
          s.gstTotal,
          s.grandTotal,
          s.paidAmount,
          s.udhaarAmount,
          s.cogsTotal,
          Math.round((s.grandTotal - (s.cogsTotal || 0)) * 100) / 100
        ]
          .map(escapeCsvCell)
          .join(',')
      )
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="VyapaarFlow_Sales_Report.csv"');
    res.send(lines.join('\n'));
  } catch (err) {
    next(err);
  }
});

router.get('/expenses', async (req, res, next) => {
  try {
    const category = String(req.query.category || '').trim();
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '50'), 10) || 50));

    const query: Record<string, any> = { storeId: req.storeId };
    if (category && category !== 'All') {
      query.category = category;
    }

    const [expenses, total, allAmounts] = await Promise.all([
      Expense.find(query)
        .sort({ date: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Expense.countDocuments(query),
      Expense.find(query).select('amount').lean()
    ]);

    const totalAmount = Math.round(allAmounts.reduce((s, e) => s + e.amount, 0) * 100) / 100;
    res.json({
      success: true,
      data: {
        expenses,
        totalAmount,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit))
        }
      }
    });
  } catch (err) {
    next(err);
  }
});

router.post('/expenses', async (req, res, next) => {
  try {
    const payload = expenseSchema.parse(req.body);
    let parsedDate = new Date();
    if (payload.date) {
      const candidate = new Date(payload.date);
      if (Number.isNaN(candidate.getTime())) {
        res.status(400).json({ success: false, message: 'Invalid expense date' });
        return;
      }
      parsedDate = candidate;
    }

    const expense = await Expense.create({
      ...payload,
      storeId: req.storeId,
      date: parsedDate
    });
    res.status(201).json({ success: true, data: expense });
  } catch (err) {
    next(err);
  }
});

router.delete('/expenses/:id', requireRoles(['OWNER', 'MANAGER']), async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid expense ID' });
      return;
    }
    const deleted = await Expense.findOneAndDelete({ _id: req.params.id, storeId: req.storeId });
    if (!deleted) {
      res.status(404).json({ success: false, message: 'Expense not found' });
      return;
    }
    res.json({ success: true, message: 'Expense removed' });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/reorder', async (req, res, next) => {
  try {
    const windowDays = 30;
    const since = new Date(Date.now() - windowDays * 86400_000);
    const [store, products, sales, suppliers] = await Promise.all([
      Store.findById(req.storeId).select('name language').lean(),
      Product.find({ storeId: req.storeId, isActive: true })
        .select('_id name sku unit stock minStock costPrice supplierId supplierName createdAt')
        .lean(),
      Sale.find({
        storeId: req.storeId,
        status: 'COMPLETED',
        createdAt: { $gte: since }
      })
        .select('items.productId items.quantity createdAt')
        .lean(),
      Supplier.find({ storeId: req.storeId }).select('_id name mobile').lean()
    ]);

    const rawLang = String(req.query.lang || store?.language || 'en');
    const lang: AppLanguage = (LANGUAGES as readonly string[]).includes(rawLang)
      ? (rawLang as AppLanguage)
      : 'en';

    const soldQtyMap = new Map<string, number>();
    const lastSoldMap = new Map<string, number>();

    for (const s of sales) {
      const ts = new Date(s.createdAt).getTime();
      for (const item of s.items) {
        const pid = item.productId.toString();
        soldQtyMap.set(pid, (soldQtyMap.get(pid) || 0) + item.quantity);
        if (!lastSoldMap.has(pid) || ts > lastSoldMap.get(pid)!) {
          lastSoldMap.set(pid, ts);
        }
      }
    }

    const supMap = new Map(suppliers.map((s) => [s._id.toString(), s]));
    const now = Date.now();

    const urgentItems: any[] = [];
    const deadStock: any[] = [];

    for (const p of products) {
      const pid = p._id.toString();
      const totalSold = soldQtyMap.get(pid) || 0;
      const avgDailySales = Math.round((totalSold / windowDays) * 100) / 100;
      const daysLeft = avgDailySales > 0 ? Math.floor(p.stock / avgDailySales) : null;

      if (p.stock <= p.minStock || (daysLeft !== null && daysLeft <= 7)) {
        const targetStock = Math.max(p.minStock * 2, Math.ceil(avgDailySales * 14), 10);
        const suggestedQty = Math.max(5, targetStock - p.stock);
        const sup = p.supplierId ? supMap.get(p.supplierId.toString()) : undefined;
        urgentItems.push({
          productId: pid,
          productName: p.name,
          sku: p.sku,
          unit: p.unit,
          currentStock: p.stock,
          minStock: p.minStock,
          avgDailySales,
          daysLeft,
          suggestedQty,
          costPrice: p.costPrice,
          estimatedCost: Math.round(suggestedQty * p.costPrice * 100) / 100,
          supplierId: sup?._id?.toString() || 'unassigned',
          supplierName: sup?.name || p.supplierName || 'General Wholesaler',
          supplierMobile: sup?.mobile || ''
        });
      }

      const lastSoldTs = lastSoldMap.get(pid);
      const daysSinceLastSale = lastSoldTs
        ? Math.floor((now - lastSoldTs) / 86400_000)
        : Math.max(14, Math.floor((now - new Date(p.createdAt).getTime()) / 86400_000));
      if (p.stock > 0 && totalSold === 0) {
        deadStock.push({
          productId: pid,
          productName: p.name,
          sku: p.sku,
          stock: p.stock,
          unit: p.unit,
          stockValue: Math.round(p.stock * p.costPrice * 100) / 100,
          daysSinceLastSale
        });
      }
    }

    urgentItems.sort((a, b) => {
      if (a.currentStock === 0 && b.currentStock > 0) return -1;
      if (b.currentStock === 0 && a.currentStock > 0) return 1;
      return (a.daysLeft ?? 999) - (b.daysLeft ?? 999) || a.currentStock - b.currentStock;
    });

    deadStock.sort((a, b) => b.stockValue - a.stockValue);

    const groupMap = new Map<string, any>();
    for (const item of urgentItems) {
      const key = item.supplierId;
      if (!groupMap.has(key)) {
        groupMap.set(key, {
          supplierId: key,
          supplierName: item.supplierName,
          supplierMobile: item.supplierMobile || '',
          estimatedTotal: 0,
          items: []
        });
      }
      const g = groupMap.get(key);
      g.items.push(item);
      g.estimatedTotal = Math.round((g.estimatedTotal + item.estimatedCost) * 100) / 100;
    }

    const supplierGroups = Array.from(groupMap.values()).map((g) => {
      const po = buildSupplierWhatsAppPO(
        store || { name: 'VyapaarFlow Store' },
        g.supplierName,
        g.supplierMobile,
        g.items,
        lang
      );
      return { ...g, ...po };
    });

    res.json({
      success: true,
      data: {
        urgentItems,
        supplierGroups,
        deadStock,
        totalDeadStockValue:
          Math.round(deadStock.reduce((s, d) => s + d.stockValue, 0) * 100) / 100
      }
    });
  } catch (err) {
    next(err);
  }
});

async function computeTodayCashFlows(storeId: string) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);

  const [todayCashSales, todayUdhaarCash, todayCashExpenses, todaySupplierCash] = await Promise.all([
    // Count only physical cash inflows (CASH bills + SPLIT bills whose paid portion was CASH)
    Sale.find({
      storeId,
      status: 'COMPLETED',
      createdAt: { $gte: start },
      $or: [
        { paymentMode: 'CASH' },
        {
          paymentMode: 'SPLIT',
          $or: [{ splitPaidMethod: 'CASH' }, { splitPaidMethod: { $exists: false } }]
        }
      ]
    })
      .select('paidAmount')
      .lean(),
    UdhaarEntry.find({
      storeId,
      type: 'PAYMENT',
      paymentMode: 'CASH',
      createdAt: { $gte: start }
    })
      .select('amount')
      .lean(),
    Expense.find({
      storeId,
      paymentMode: 'CASH',
      date: { $gte: start }
    })
      .select('amount')
      .lean(),
    SupplierTransaction.find({
      storeId,
      paymentMode: 'CASH',
      createdAt: { $gte: start }
    })
      .select('paidAmount')
      .lean()
  ]);

  const cashSales =
    Math.round(todayCashSales.reduce((s, x) => s + (x.paidAmount || 0), 0) * 100) / 100;
  const udhaarCashIn =
    Math.round(todayUdhaarCash.reduce((s, x) => s + (x.amount || 0), 0) * 100) / 100;
  const cashExpenses =
    Math.round(todayCashExpenses.reduce((s, x) => s + (x.amount || 0), 0) * 100) / 100;
  const supplierCashOut =
    Math.round(todaySupplierCash.reduce((s, x) => s + (x.paidAmount || 0), 0) * 100) / 100;

  return {
    date: toIsoDay(new Date()),
    cashSales,
    udhaarCashIn,
    cashExpenses,
    supplierCashOut,
    netCashMovement:
      Math.round((cashSales + udhaarCashIn - cashExpenses - supplierCashOut) * 100) / 100
  };
}

router.get('/galla/today', async (req, res, next) => {
  try {
    const [flows, history] = await Promise.all([
      computeTodayCashFlows(req.storeId),
      GallaClosing.find({ storeId: req.storeId }).sort({ createdAt: -1 }).limit(15).lean()
    ]);

    const suggestedOpeningCash = history[0]?.countedCash ?? 2000;
    res.json({
      success: true,
      data: {
        ...flows,
        suggestedOpeningCash,
        history
      }
    });
  } catch (err) {
    next(err);
  }
});

router.post('/galla/close', requireRoles(['OWNER', 'MANAGER']), async (req, res, next) => {
  try {
    const payload = gallaCloseSchema.parse(req.body);
    const flows = await computeTodayCashFlows(req.storeId);
    const d = payload.denominations;
    const countedCash =
      Math.round(
        (d.n500 * 500 +
          d.n200 * 200 +
          d.n100 * 100 +
          d.n50 * 50 +
          d.n20 * 20 +
          d.n10 * 10 +
          d.coins) *
          100
      ) / 100;
    const expectedCash = Math.round((payload.openingCash + flows.netCashMovement) * 100) / 100;
    const difference = Math.round((countedCash - expectedCash) * 100) / 100;

    const record = await GallaClosing.create({
      storeId: req.storeId,
      date: flows.date,
      openingCash: payload.openingCash,
      cashSales: flows.cashSales,
      udhaarCashIn: flows.udhaarCashIn,
      cashExpenses: flows.cashExpenses,
      supplierCashOut: flows.supplierCashOut,
      expectedCash,
      denominations: d,
      countedCash,
      difference,
      note: payload.note || ''
    });

    res.status(201).json({ success: true, data: record });
  } catch (err) {
    next(err);
  }
});

export default router;

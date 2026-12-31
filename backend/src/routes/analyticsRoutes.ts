import { Router } from 'express';
import { expenseSchema, GST_SLABS } from '@vyapaarflow/shared';
import { Customer, Expense, Product, Sale, Supplier, isValidObjectId } from '../models';

const router = Router();

function parseDateRange(query: Record<string, any>): { from: Date; to: Date } {
  const now = new Date();
  const to = query.to ? new Date(`${query.to}T23:59:59.999`) : now;
  let from: Date;
  if (query.from) {
    from = new Date(`${query.from}T00:00:00.000`);
  } else {
    const days = Math.min(365, Math.max(1, Number(query.days) || 30));
    from = new Date(to);
    from.setDate(from.getDate() - (days - 1));
    from.setHours(0, 0, 0, 0);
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
        .sort({ createdAt: 1 })
        .lean(),
      Expense.find({
        storeId: req.storeId,
        date: { $gte: from, $lte: to }
      }).lean(),
      Product.find({ storeId: req.storeId, isActive: true }).lean(),
      Customer.find({ storeId: req.storeId }).lean(),
      Supplier.find({ storeId: req.storeId }).lean(),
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

    // Daily chart series across all calendar days in range (capped at 60 points for clean rendering)
    const dayBuckets = new Map<string, { sales: number; profit: number; bills: number }>();
    const cursor = new Date(from);
    cursor.setHours(0, 0, 0, 0);
    const endDay = new Date(to);
    endDay.setHours(0, 0, 0, 0);
    while (cursor <= endDay) {
      dayBuckets.set(toIsoDay(cursor), { sales: 0, profit: 0, bills: 0 });
      cursor.setDate(cursor.getDate() + 1);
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
        bucket.profit = Math.round((bucket.profit + (s.grandTotal - (s.cogsTotal || 0))) * 100) / 100;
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
        totalUdhaarDue: Math.round(customers.reduce((s, c) => s + (c.udhaarBalance || 0), 0) * 100) / 100,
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

router.get('/analytics/export-csv', async (req, res, next) => {
  try {
    const { from, to } = parseDateRange(req.query);
    const sales = await Sale.find({
      storeId: req.storeId,
      createdAt: { $gte: from, $lte: to }
    })
      .sort({ createdAt: -1 })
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
    const query: Record<string, any> = { storeId: req.storeId };
    if (category && category !== 'All') {
      query.category = category;
    }
    const expenses = await Expense.find(query).sort({ date: -1, createdAt: -1 }).lean();
    const totalAmount = Math.round(expenses.reduce((s, e) => s + e.amount, 0) * 100) / 100;
    res.json({ success: true, data: { expenses, totalAmount } });
  } catch (err) {
    next(err);
  }
});

router.post('/expenses', async (req, res, next) => {
  try {
    const payload = expenseSchema.parse(req.body);
    const expense = await Expense.create({
      ...payload,
      storeId: req.storeId,
      date: payload.date ? new Date(payload.date) : new Date()
    });
    res.status(201).json({ success: true, data: expense });
  } catch (err) {
    next(err);
  }
});

router.delete('/expenses/:id', async (req, res, next) => {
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

export default router;

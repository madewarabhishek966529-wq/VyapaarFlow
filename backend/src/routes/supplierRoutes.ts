import { Router } from 'express';
import {
  supplierPaymentSchema,
  supplierPurchaseSchema,
  supplierSchema
} from '@vyapaarflow/shared';
import {
  Product,
  StockMovement,
  Supplier,
  SupplierTransaction,
  isValidObjectId
} from '../models';
import { requireRoles } from '../middleware/auth';

const router = Router();

router.get('/', async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '50'), 10) || 50));

    const query: Record<string, any> = { storeId: req.storeId };
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { contactPerson: { $regex: escaped, $options: 'i' } },
        { mobile: { $regex: escaped, $options: 'i' } }
      ];
    }

    const [suppliers, total, allTotals] = await Promise.all([
      Supplier.find(query)
        .sort({ payableBalance: -1, name: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Supplier.countDocuments(query),
      Supplier.find({ storeId: req.storeId }).select('payableBalance totalPurchased').lean()
    ]);

    const totalPayable = allTotals.reduce((s, sup) => s + (sup.payableBalance || 0), 0);
    const totalPurchased = allTotals.reduce((s, sup) => s + (sup.totalPurchased || 0), 0);

    res.json({
      success: true,
      data: {
        suppliers,
        totalPayable: Math.round(totalPayable * 100) / 100,
        totalPurchased: Math.round(totalPurchased * 100) / 100,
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

router.post('/', requireRoles(['OWNER', 'MANAGER']), async (req, res, next) => {
  try {
    const payload = supplierSchema.parse(req.body);
    const supplier = await Supplier.create({
      ...payload,
      storeId: req.storeId,
      totalPurchased: 0,
      totalPaid: 0,
      payableBalance: 0
    });
    res.status(201).json({ success: true, data: supplier });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', requireRoles(['OWNER', 'MANAGER']), async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid supplier ID' });
      return;
    }
    const payload = supplierSchema.partial().parse(req.body);
    const updated = await Supplier.findOneAndUpdate(
      { _id: req.params.id, storeId: req.storeId },
      { $set: payload },
      { new: true }
    );
    if (!updated) {
      res.status(404).json({ success: false, message: 'Supplier not found' });
      return;
    }
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/transactions', async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid supplier ID' });
      return;
    }
    const [supplier, transactions] = await Promise.all([
      Supplier.findOne({ _id: req.params.id, storeId: req.storeId }).lean(),
      SupplierTransaction.find({ storeId: req.storeId, supplierId: req.params.id })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean()
    ]);
    if (!supplier) {
      res.status(404).json({ success: false, message: 'Supplier not found' });
      return;
    }
    res.json({ success: true, data: { supplier, transactions } });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/purchase', requireRoles(['OWNER', 'MANAGER']), async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid supplier ID' });
      return;
    }
    const payload = supplierPurchaseSchema.parse(req.body);
    const supplier = await Supplier.findOne({ _id: req.params.id, storeId: req.storeId }).lean();
    if (!supplier) {
      res.status(404).json({ success: false, message: 'Supplier not found' });
      return;
    }

    const prodIds = payload.items.map((i) => i.productId);
    if (prodIds.some((id) => !isValidObjectId(id))) {
      res.status(400).json({ success: false, message: 'Invalid product ID in purchase' });
      return;
    }

    // Batch product lookup eliminates N+1 queries
    const foundProducts = await Product.find({
      _id: { $in: prodIds },
      storeId: req.storeId
    }).lean();
    const prodMap = new Map(foundProducts.map((p) => [p._id.toString(), p]));

    const lineItems = [];
    let totalAmount = 0;
    for (const item of payload.items) {
      const product = prodMap.get(item.productId);
      if (!product) {
        res.status(404).json({ success: false, message: 'Purchase product not found' });
        return;
      }
      const lineTotal = Math.round(item.quantity * item.purchasePrice * 100) / 100;
      totalAmount = Math.round((totalAmount + lineTotal) * 100) / 100;
      lineItems.push({ product, quantity: item.quantity, purchasePrice: item.purchasePrice, lineTotal });
    }

    if (payload.paidAmount > totalAmount) {
      res.status(400).json({
        success: false,
        message: 'Paid amount cannot exceed purchase bill total'
      });
      return;
    }

    const invoiceNo = payload.invoiceNo?.trim() || `PO-${String(Date.now()).slice(-6)}`;

    // Batched stock increment + cost update
    await Product.bulkWrite(
      lineItems.map((line) => ({
        updateOne: {
          filter: { _id: line.product._id, storeId: req.storeId },
          update: {
            $inc: { stock: line.quantity },
            $set: {
              supplierId: supplier._id,
              supplierName: supplier.name,
              ...(line.purchasePrice > 0 ? { costPrice: line.purchasePrice } : {})
            }
          }
        }
      }))
    );

    const refreshed = await Product.find({ _id: { $in: prodIds }, storeId: req.storeId })
      .select('_id stock')
      .lean();
    const stockMap = new Map(refreshed.map((p) => [p._id.toString(), p.stock]));

    await StockMovement.insertMany(
      lineItems.map((line) => ({
        storeId: req.storeId,
        productId: line.product._id,
        productName: line.product.name,
        type: 'PURCHASE',
        qtyDelta: line.quantity,
        stockAfter: stockMap.get(line.product._id.toString()) ?? line.product.stock + line.quantity,
        reference: invoiceNo,
        note: `Purchased from ${supplier.name}`
      }))
    );

    const addedPayable = Math.round((totalAmount - payload.paidAmount) * 100) / 100;
    const updatedSupplier = await Supplier.findOneAndUpdate(
      { _id: supplier._id, storeId: req.storeId },
      {
        $inc: {
          totalPurchased: totalAmount,
          totalPaid: payload.paidAmount,
          payableBalance: addedPayable
        }
      },
      { new: true }
    );

    const transaction = await SupplierTransaction.create({
      storeId: req.storeId,
      supplierId: supplier._id,
      type: 'PURCHASE',
      invoiceNo,
      items: lineItems.map((l) => ({
        productId: l.product._id,
        productName: l.product.name,
        unit: l.product.unit,
        quantity: l.quantity,
        purchasePrice: l.purchasePrice,
        lineTotal: l.lineTotal
      })),
      totalAmount,
      paidAmount: payload.paidAmount,
      balanceAfter: Math.round((updatedSupplier?.payableBalance || 0) * 100) / 100,
      paymentMode: payload.paymentMode,
      note: payload.note || `Stock purchase ${invoiceNo}`
    });

    res.status(201).json({ success: true, data: { supplier: updatedSupplier, transaction } });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/payment', requireRoles(['OWNER', 'MANAGER']), async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid supplier ID' });
      return;
    }
    const payload = supplierPaymentSchema.parse(req.body);

    // Atomic conditional decrement prevents concurrent supplier overpayment
    const supplier = await Supplier.findOneAndUpdate(
      { _id: req.params.id, storeId: req.storeId, payableBalance: { $gte: payload.amount } },
      {
        $inc: {
          totalPaid: payload.amount,
          payableBalance: -payload.amount
        }
      },
      { new: true }
    );

    if (!supplier) {
      const existing = await Supplier.findOne({ _id: req.params.id, storeId: req.storeId })
        .select('payableBalance')
        .lean();
      if (!existing) {
        res.status(404).json({ success: false, message: 'Supplier not found' });
        return;
      }
      res.status(400).json({
        success: false,
        message: `Payment exceeds supplier payable balance of ₹${existing.payableBalance}`
      });
      return;
    }

    const transaction = await SupplierTransaction.create({
      storeId: req.storeId,
      supplierId: supplier._id,
      type: 'PAYMENT',
      invoiceNo: `PAY-${String(Date.now()).slice(-6)}`,
      items: [],
      totalAmount: 0,
      paidAmount: payload.amount,
      balanceAfter: Math.max(0, Math.round(supplier.payableBalance * 100) / 100),
      paymentMode: payload.paymentMode,
      note: payload.note || `Payment via ${payload.paymentMode}`
    });

    res.status(201).json({ success: true, data: { supplier, transaction } });
  } catch (err) {
    next(err);
  }
});

export default router;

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

const router = Router();

router.get('/', async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const query: Record<string, any> = { storeId: req.storeId };
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { contactPerson: { $regex: escaped, $options: 'i' } },
        { mobile: { $regex: escaped, $options: 'i' } }
      ];
    }

    const suppliers = await Supplier.find(query).sort({ payableBalance: -1, name: 1 }).lean();
    const totalPayable = suppliers.reduce((s, sup) => s + (sup.payableBalance || 0), 0);
    const totalPurchased = suppliers.reduce((s, sup) => s + (sup.totalPurchased || 0), 0);

    res.json({
      success: true,
      data: {
        suppliers,
        totalPayable: Math.round(totalPayable * 100) / 100,
        totalPurchased: Math.round(totalPurchased * 100) / 100
      }
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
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

router.put('/:id', async (req, res, next) => {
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

router.post('/:id/purchase', async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid supplier ID' });
      return;
    }
    const payload = supplierPurchaseSchema.parse(req.body);
    const supplier = await Supplier.findOne({ _id: req.params.id, storeId: req.storeId });
    if (!supplier) {
      res.status(404).json({ success: false, message: 'Supplier not found' });
      return;
    }

    const lineItems = [];
    let totalAmount = 0;

    for (const item of payload.items) {
      if (!isValidObjectId(item.productId)) {
        res.status(400).json({ success: false, message: 'Invalid product ID in purchase' });
        return;
      }
      const product = await Product.findOne({ _id: item.productId, storeId: req.storeId });
      if (!product) {
        res.status(404).json({ success: false, message: 'Purchase product not found' });
        return;
      }
      const lineTotal = Math.round(item.quantity * item.purchasePrice * 100) / 100;
      totalAmount = Math.round((totalAmount + lineTotal) * 100) / 100;
      lineItems.push({
        product,
        quantity: item.quantity,
        purchasePrice: item.purchasePrice,
        lineTotal
      });
    }

    if (payload.paidAmount > totalAmount) {
      res.status(400).json({
        success: false,
        message: 'Paid amount cannot exceed purchase bill total'
      });
      return;
    }

    const invoiceNo = payload.invoiceNo?.trim() || `PO-${String(Date.now()).slice(-6)}`;

    for (const line of lineItems) {
      line.product.stock += line.quantity;
      if (line.purchasePrice > 0) {
        line.product.costPrice = line.purchasePrice;
      }
      line.product.supplierId = supplier._id as any;
      line.product.supplierName = supplier.name;
      await line.product.save();

      await StockMovement.create({
        storeId: req.storeId,
        productId: line.product._id,
        productName: line.product.name,
        type: 'PURCHASE',
        qtyDelta: line.quantity,
        stockAfter: line.product.stock,
        reference: invoiceNo,
        note: `Purchased from ${supplier.name}`
      });
    }

    const addedPayable = Math.round((totalAmount - payload.paidAmount) * 100) / 100;
    supplier.totalPurchased = Math.round((supplier.totalPurchased + totalAmount) * 100) / 100;
    supplier.totalPaid = Math.round((supplier.totalPaid + payload.paidAmount) * 100) / 100;
    supplier.payableBalance = Math.round((supplier.payableBalance + addedPayable) * 100) / 100;
    await supplier.save();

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
      balanceAfter: supplier.payableBalance,
      paymentMode: payload.paymentMode,
      note: payload.note || `Stock purchase ${invoiceNo}`
    });

    res.status(201).json({ success: true, data: { supplier, transaction } });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/payment', async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid supplier ID' });
      return;
    }
    const payload = supplierPaymentSchema.parse(req.body);
    const supplier = await Supplier.findOne({ _id: req.params.id, storeId: req.storeId });
    if (!supplier) {
      res.status(404).json({ success: false, message: 'Supplier not found' });
      return;
    }
    if (payload.amount > supplier.payableBalance) {
      res.status(400).json({
        success: false,
        message: `Payment exceeds supplier payable balance of ₹${supplier.payableBalance}`
      });
      return;
    }

    supplier.totalPaid = Math.round((supplier.totalPaid + payload.amount) * 100) / 100;
    supplier.payableBalance = Math.round((supplier.payableBalance - payload.amount) * 100) / 100;
    await supplier.save();

    const transaction = await SupplierTransaction.create({
      storeId: req.storeId,
      supplierId: supplier._id,
      type: 'PAYMENT',
      invoiceNo: `PAY-${String(Date.now()).slice(-6)}`,
      items: [],
      totalAmount: 0,
      paidAmount: payload.amount,
      balanceAfter: supplier.payableBalance,
      paymentMode: payload.paymentMode,
      note: payload.note || `Payment via ${payload.paymentMode}`
    });

    res.status(201).json({ success: true, data: { supplier, transaction } });
  } catch (err) {
    next(err);
  }
});

export default router;

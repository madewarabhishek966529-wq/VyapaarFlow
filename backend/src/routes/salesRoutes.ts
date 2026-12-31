import { Router } from 'express';
import { calculateBillTotals, saleCreateSchema } from '@vyapaarflow/shared';
import {
  Customer,
  Product,
  Sale,
  StockMovement,
  Store,
  UdhaarEntry,
  isValidObjectId
} from '../models';
import { buildUpiLink, formatThermalReceipt } from '../services/billing';

const router = Router();

router.get('/', async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));

    const query: Record<string, any> = { storeId: req.storeId };
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { invoiceNumber: { $regex: escaped, $options: 'i' } },
        { customerName: { $regex: escaped, $options: 'i' } },
        { customerMobile: { $regex: escaped, $options: 'i' } }
      ];
    }

    const sales = await Sale.find(query).sort({ createdAt: -1 }).limit(limit).lean();
    res.json({ success: true, data: sales });
  } catch (err) {
    next(err);
  }
});

router.get('/customer/:customerId/last', async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.customerId)) {
      res.status(400).json({ success: false, message: 'Invalid customer ID' });
      return;
    }
    const lastSale = await Sale.findOne({
      storeId: req.storeId,
      customerId: req.params.customerId,
      status: 'COMPLETED'
    })
      .sort({ createdAt: -1 })
      .lean();
    res.json({ success: true, data: lastSale || null });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/receipt', async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid sale ID' });
      return;
    }
    const [sale, store] = await Promise.all([
      Sale.findOne({ _id: req.params.id, storeId: req.storeId }).lean(),
      Store.findById(req.storeId).lean()
    ]);
    if (!sale || !store) {
      res.status(404).json({ success: false, message: 'Invoice not found' });
      return;
    }
    const receiptText = formatThermalReceipt(store, sale);
    const upiLink = buildUpiLink(
      store.upiId,
      store.upiName || store.name,
      sale.grandTotal,
      `Bill ${sale.invoiceNumber}`
    );
    res.json({ success: true, data: { sale, store, receiptText, upiLink } });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  const decremented: { productId: string; quantity: number }[] = [];
  try {
    const payload = saleCreateSchema.parse(req.body);

    const productIds = payload.items.map((i) => i.productId);
    if (productIds.some((id) => !isValidObjectId(id))) {
      res.status(400).json({ success: false, message: 'One or more product IDs are invalid' });
      return;
    }

    const products = await Product.find({
      _id: { $in: productIds },
      storeId: req.storeId,
      isActive: true
    }).lean();

    const prodMap = new Map(products.map((p) => [p._id.toString(), p]));
    const lineInputs = [];

    // Aggregate quantities per product to check stock accurately
    const qtyByProduct = new Map<string, number>();
    for (const item of payload.items) {
      const prod = prodMap.get(item.productId);
      if (!prod) {
        res.status(404).json({ success: false, message: 'A cart product was not found' });
        return;
      }
      qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) || 0) + item.quantity);
      lineInputs.push({
        productId: prod._id.toString(),
        productName: prod.name,
        sku: prod.sku,
        unit: prod.unit,
        quantity: item.quantity,
        costPrice: prod.costPrice,
        unitPrice: prod.sellingPrice,
        mrp: prod.mrp,
        discountPercent: item.discountPercent,
        gstRate: prod.gstRate
      });
    }

    const calculated = calculateBillTotals(lineInputs, payload.billDiscountPercent);

    let paidAmount: number;
    if (payload.paymentMode === 'UDHAAR') {
      paidAmount = 0;
    } else if (payload.paymentMode === 'SPLIT') {
      paidAmount = Math.max(0, Math.min(calculated.grandTotal, Number(payload.paidAmount ?? 0)));
    } else {
      paidAmount = calculated.grandTotal;
    }
    const udhaarAmount = Math.max(0, Math.round((calculated.grandTotal - paidAmount) * 100) / 100);

    let customer: any = null;
    if (payload.customerId && isValidObjectId(payload.customerId)) {
      customer = await Customer.findOne({ _id: payload.customerId, storeId: req.storeId });
    }
    if (udhaarAmount > 0 && !customer) {
      res.status(400).json({
        success: false,
        message: 'Please select a customer for Udhaar or split credit bills'
      });
      return;
    }

    // Atomically deduct stock for every product; roll back on shortage
    for (const [prodId, qty] of qtyByProduct.entries()) {
      const updated = await Product.findOneAndUpdate(
        { _id: prodId, storeId: req.storeId, stock: { $gte: qty } },
        { $inc: { stock: -qty } },
        { new: true }
      );
      if (!updated) {
        const prod = prodMap.get(prodId);
        throw Object.assign(
          new Error(`Insufficient stock for ${prod?.name || 'item'} (available: ${prod?.stock ?? 0})`),
          { statusCode: 400 }
        );
      }
      decremented.push({ productId: prodId, quantity: qty });
    }

    // Sequential invoice number
    const storeBefore = await Store.findByIdAndUpdate(
      req.storeId,
      { $inc: { nextInvoiceNumber: 1 } },
      { new: false }
    ).lean();
    if (!storeBefore) {
      throw new Error('Store not found');
    }
    const invoiceNumber = `${storeBefore.invoicePrefix || 'VF-'}${storeBefore.nextInvoiceNumber}`;

    const sale = await Sale.create({
      storeId: req.storeId,
      invoiceNumber,
      ...calculated,
      paymentMode: payload.paymentMode,
      paidAmount,
      udhaarAmount,
      customerId: customer?._id,
      customerName: customer?.name || payload.customerName?.trim() || 'Walk-in Customer',
      customerMobile: customer?.mobile || payload.customerMobile?.trim() || '',
      status: 'COMPLETED'
    });

    // Record stock movement audit entries
    const latestProducts = await Product.find({ _id: { $in: Array.from(qtyByProduct.keys()) } }).lean();
    const latestMap = new Map(latestProducts.map((p) => [p._id.toString(), p]));
    await StockMovement.insertMany(
      Array.from(qtyByProduct.entries()).map(([prodId, qty]) => ({
        storeId: req.storeId,
        productId: prodId,
        productName: prodMap.get(prodId)!.name,
        type: 'SALE',
        qtyDelta: -qty,
        stockAfter: latestMap.get(prodId)?.stock ?? 0,
        reference: invoiceNumber,
        note: `Sold on bill ${invoiceNumber}`
      }))
    );

    if (customer) {
      customer.totalPurchased = Math.round((customer.totalPurchased + calculated.grandTotal) * 100) / 100;
      if (udhaarAmount > 0) {
        customer.udhaarBalance = Math.round((customer.udhaarBalance + udhaarAmount) * 100) / 100;
      }
      await customer.save();

      if (udhaarAmount > 0) {
        await UdhaarEntry.create({
          storeId: req.storeId,
          customerId: customer._id,
          type: 'CREDIT',
          amount: udhaarAmount,
          balanceAfter: customer.udhaarBalance,
          paymentMode: payload.paymentMode,
          invoiceNumber,
          note:
            payload.paymentMode === 'SPLIT'
              ? `Split bill ${invoiceNumber} (₹${paidAmount} paid)`
              : `Credit bill ${invoiceNumber}`
        });
      }
    }

    const receiptText = formatThermalReceipt(storeBefore, sale);
    const upiLink = buildUpiLink(
      storeBefore.upiId,
      storeBefore.upiName || storeBefore.name,
      sale.grandTotal,
      `Bill ${invoiceNumber}`
    );

    res.status(201).json({
      success: true,
      data: { sale, store: storeBefore, receiptText, upiLink }
    });
  } catch (err) {
    // Restore any stock already deducted if a later line failed
    if (decremented.length > 0) {
      await Promise.all(
        decremented.map(({ productId, quantity }) =>
          Product.findByIdAndUpdate(productId, { $inc: { stock: quantity } })
        )
      ).catch(() => {});
    }
    next(err);
  }
});

router.post('/:id/return', async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid sale ID' });
      return;
    }
    const sale = await Sale.findOne({ _id: req.params.id, storeId: req.storeId });
    if (!sale) {
      res.status(404).json({ success: false, message: 'Invoice not found' });
      return;
    }
    if (sale.status === 'RETURNED') {
      res.status(400).json({ success: false, message: 'This bill has already been returned' });
      return;
    }

    sale.status = 'RETURNED';
    sale.returnedAt = new Date();
    await sale.save();

    for (const item of sale.items) {
      const updated = await Product.findOneAndUpdate(
        { _id: item.productId, storeId: req.storeId },
        { $inc: { stock: item.quantity } },
        { new: true }
      );
      if (updated) {
        await StockMovement.create({
          storeId: req.storeId,
          productId: updated._id,
          productName: updated.name,
          type: 'RETURN',
          qtyDelta: item.quantity,
          stockAfter: updated.stock,
          reference: sale.invoiceNumber,
          note: `Returned from bill ${sale.invoiceNumber}`
        });
      }
    }

    if (sale.customerId && sale.udhaarAmount > 0) {
      const customer = await Customer.findOne({ _id: sale.customerId, storeId: req.storeId });
      if (customer) {
        const creditReverse = Math.min(customer.udhaarBalance, sale.udhaarAmount);
        if (creditReverse > 0) {
          customer.udhaarBalance = Math.round((customer.udhaarBalance - creditReverse) * 100) / 100;
          await customer.save();
          await UdhaarEntry.create({
            storeId: req.storeId,
            customerId: customer._id,
            type: 'PAYMENT',
            amount: creditReverse,
            balanceAfter: customer.udhaarBalance,
            invoiceNumber: sale.invoiceNumber,
            note: `Udhaar reversed for returned bill ${sale.invoiceNumber}`
          });
        }
      }
    }

    res.json({ success: true, message: `Bill ${sale.invoiceNumber} returned and stock restored`, data: sale });
  } catch (err) {
    next(err);
  }
});

export default router;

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
import { requireRoles } from '../middleware/auth';
import { buildUpiLink, formatThermalReceipt } from '../services/billing';

const router = Router();

router.get('/', async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '25'), 10) || 25));

    const query: Record<string, any> = { storeId: req.storeId };
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { invoiceNumber: { $regex: escaped, $options: 'i' } },
        { customerName: { $regex: escaped, $options: 'i' } },
        { customerMobile: { $regex: escaped, $options: 'i' } }
      ];
    }

    const [sales, total] = await Promise.all([
      Sale.find(query)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Sale.countDocuments(query)
    ]);

    res.json({
      success: true,
      data: sales,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit))
      }
    });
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

    // Idempotency guard prevents duplicate bills on double-click or network retry
    if (payload.idempotencyKey) {
      const existingSale = await Sale.findOne({
        storeId: req.storeId,
        idempotencyKey: payload.idempotencyKey
      }).lean();
      if (existingSale) {
        const store = await Store.findById(req.storeId).lean();
        const receiptText = formatThermalReceipt(store || {}, existingSale);
        const upiLink = buildUpiLink(
          store?.upiId || '',
          store?.upiName || store?.name || '',
          existingSale.grandTotal,
          `Bill ${existingSale.invoiceNumber}`
        );
        res.status(200).json({
          success: true,
          deduplicated: true,
          data: { sale: existingSale, store, receiptText, upiLink }
        });
        return;
      }
    }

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
      customer = await Customer.findOne({ _id: payload.customerId, storeId: req.storeId }).lean();
    }
    if (udhaarAmount > 0 && !customer) {
      res.status(400).json({
        success: false,
        message: 'Please select a customer for Udhaar or split credit bills'
      });
      return;
    }

    // Atomically deduct stock for every product; roll back on shortage
    const updatedStockMap = new Map<string, number>();
    for (const [prodId, qty] of qtyByProduct.entries()) {
      const updated = await Product.findOneAndUpdate(
        { _id: prodId, storeId: req.storeId, stock: { $gte: qty } },
        { $inc: { stock: -qty } },
        { new: true }
      ).lean();
      if (!updated) {
        const prod = prodMap.get(prodId);
        throw Object.assign(
          new Error(`Insufficient stock for ${prod?.name || 'item'} (available: ${prod?.stock ?? 0})`),
          { statusCode: 400 }
        );
      }
      decremented.push({ productId: prodId, quantity: qty });
      updatedStockMap.set(prodId, updated.stock);
    }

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
      ...(payload.idempotencyKey ? { idempotencyKey: payload.idempotencyKey } : {}),
      ...calculated,
      paymentMode: payload.paymentMode,
      splitPaidMethod: payload.splitPaidMethod || 'CASH',
      paidAmount,
      udhaarAmount,
      customerId: customer?._id,
      customerName: customer?.name || payload.customerName?.trim() || 'Walk-in Customer',
      customerMobile: customer?.mobile || payload.customerMobile?.trim() || '',
      status: 'COMPLETED'
    });

    await StockMovement.insertMany(
      Array.from(qtyByProduct.entries()).map(([prodId, qty]) => ({
        storeId: req.storeId,
        productId: prodId,
        productName: prodMap.get(prodId)!.name,
        type: 'SALE',
        qtyDelta: -qty,
        stockAfter: updatedStockMap.get(prodId) ?? 0,
        reference: invoiceNumber,
        note: `Sold on bill ${invoiceNumber}`
      }))
    );

    if (customer) {
      const updatedCustomer = await Customer.findOneAndUpdate(
        { _id: customer._id, storeId: req.storeId },
        {
          $inc: {
            totalPurchased: calculated.grandTotal,
            ...(udhaarAmount > 0 ? { udhaarBalance: udhaarAmount } : {})
          }
        },
        { new: true }
      ).lean();

      if (udhaarAmount > 0 && updatedCustomer) {
        await UdhaarEntry.create({
          storeId: req.storeId,
          customerId: customer._id,
          type: 'CREDIT',
          amount: udhaarAmount,
          balanceAfter: Math.round(updatedCustomer.udhaarBalance * 100) / 100,
          paymentMode: payload.paymentMode,
          invoiceNumber,
          note:
            payload.paymentMode === 'SPLIT'
              ? `Split bill ${invoiceNumber} (₹${paidAmount} via ${payload.splitPaidMethod || 'CASH'})`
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
  } catch (err: any) {
    if (decremented.length > 0) {
      await Product.bulkWrite(
        decremented.map(({ productId, quantity }) => ({
          updateOne: {
            filter: { _id: productId },
            update: { $inc: { stock: quantity } }
          }
        }))
      ).catch(() => {});
    }

    // Handle concurrent identical idempotencyKey race cleanly
    if (err?.code === 11000 && err?.keyPattern?.idempotencyKey && req.body?.idempotencyKey) {
      const existingSale = await Sale.findOne({
        storeId: req.storeId,
        idempotencyKey: req.body.idempotencyKey
      }).lean();
      if (existingSale) {
        const store = await Store.findById(req.storeId).lean();
        res.status(200).json({
          success: true,
          deduplicated: true,
          data: {
            sale: existingSale,
            store,
            receiptText: formatThermalReceipt(store || {}, existingSale),
            upiLink: buildUpiLink(
              store?.upiId || '',
              store?.upiName || store?.name || '',
              existingSale.grandTotal,
              `Bill ${existingSale.invoiceNumber}`
            )
          }
        });
        return;
      }
    }
    next(err);
  }
});

router.post('/:id/return', requireRoles(['OWNER', 'MANAGER']), async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid sale ID' });
      return;
    }

    // Atomic state transition prevents concurrent double returns
    const sale = await Sale.findOneAndUpdate(
      { _id: req.params.id, storeId: req.storeId, status: 'COMPLETED' },
      { $set: { status: 'RETURNED', returnedAt: new Date() } },
      { new: true }
    );

    if (!sale) {
      const exists = await Sale.findOne({ _id: req.params.id, storeId: req.storeId })
        .select('status')
        .lean();
      if (!exists) {
        res.status(404).json({ success: false, message: 'Invoice not found' });
        return;
      }
      res.status(400).json({ success: false, message: 'This bill has already been returned' });
      return;
    }

    // Batched stock restoration avoids N+1 loops
    const qtyByProd = new Map<string, number>();
    for (const item of sale.items) {
      const pid = item.productId.toString();
      qtyByProd.set(pid, (qtyByProd.get(pid) || 0) + item.quantity);
    }

    if (qtyByProd.size > 0) {
      await Product.bulkWrite(
        Array.from(qtyByProd.entries()).map(([productId, quantity]) => ({
          updateOne: {
            filter: { _id: productId, storeId: req.storeId },
            update: { $inc: { stock: quantity } }
          }
        }))
      );

      const updatedProds = await Product.find({
        _id: { $in: Array.from(qtyByProd.keys()) },
        storeId: req.storeId
      })
        .select('_id name stock')
        .lean();

      if (updatedProds.length > 0) {
        await StockMovement.insertMany(
          updatedProds.map((p) => ({
            storeId: req.storeId,
            productId: p._id,
            productName: p.name,
            type: 'RETURN',
            qtyDelta: qtyByProd.get(p._id.toString()) || 0,
            stockAfter: p.stock,
            reference: sale.invoiceNumber,
            note: `Returned from bill ${sale.invoiceNumber}`
          }))
        );
      }
    }

    if (sale.customerId && sale.udhaarAmount > 0) {
      const updatedCustomer = await Customer.findOneAndUpdate(
        { _id: sale.customerId, storeId: req.storeId, udhaarBalance: { $gt: 0 } },
        [
          {
            $set: {
              udhaarBalance: {
                $max: [0, { $round: [{ $subtract: ['$udhaarBalance', sale.udhaarAmount] }, 2] }]
              }
            }
          }
        ],
        { new: true }
      ).lean();

      if (updatedCustomer) {
        await UdhaarEntry.create({
          storeId: req.storeId,
          customerId: sale.customerId,
          type: 'PAYMENT',
          amount: sale.udhaarAmount,
          balanceAfter: updatedCustomer.udhaarBalance,
          invoiceNumber: sale.invoiceNumber,
          note: `Udhaar reversed for returned bill ${sale.invoiceNumber}`
        });
      }
    }

    res.json({
      success: true,
      message: `Bill ${sale.invoiceNumber} returned and stock restored`,
      data: sale
    });
  } catch (err) {
    next(err);
  }
});

export default router;

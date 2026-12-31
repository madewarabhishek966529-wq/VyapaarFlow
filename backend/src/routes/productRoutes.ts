import { Router } from 'express';
import { Types } from 'mongoose';
import {
  SUBSCRIPTION_PLANS,
  productSchema,
  stockAdjustSchema
} from '@vyapaarflow/shared';
import { Product, StockMovement, Store, Supplier, isValidObjectId } from '../models';
import { requireRoles } from '../middleware/auth';
import { expensiveRateLimiter } from '../middleware/rateLimit';
import { lookupExternalBarcode } from '../services/barcodeLookup';

const router = Router();

router.get('/', async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const category = String(req.query.category || '').trim();
    const stockFilter = String(req.query.stockFilter || 'all').toLowerCase();
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '100'), 10) || 100));

    const storeObjectId = new Types.ObjectId(req.storeId);
    const filterMatch: Record<string, any> = { storeId: storeObjectId, isActive: true };

    if (category && category !== 'All') {
      filterMatch.category = category;
    }
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filterMatch.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { sku: { $regex: escaped, $options: 'i' } },
        { barcode: { $regex: escaped, $options: 'i' } }
      ];
    }
    if (stockFilter === 'out') {
      filterMatch.stock = 0;
    } else if (stockFilter === 'low') {
      filterMatch.$expr = { $lte: ['$stock', '$minStock'] };
    }

    // Single aggregation avoids double full-collection scan
    const [result] = await Product.aggregate([
      { $match: { storeId: storeObjectId, isActive: true } },
      {
        $facet: {
          stats: [
            {
              $group: {
                _id: null,
                totalCount: { $sum: 1 },
                outOfStockCount: { $sum: { $cond: [{ $eq: ['$stock', 0] }, 1, 0] } },
                lowStockCount: {
                  $sum: {
                    $cond: [
                      { $and: [{ $gt: ['$stock', 0] }, { $lte: ['$stock', '$minStock'] }] },
                      1,
                      0
                    ]
                  }
                }
              }
            }
          ],
          filteredCount: [{ $match: filterMatch }, { $count: 'count' }],
          products: [
            { $match: filterMatch },
            { $sort: { name: 1 } },
            { $skip: (page - 1) * limit },
            { $limit: limit }
          ]
        }
      }
    ]);

    const stats = result?.stats?.[0] || { totalCount: 0, lowStockCount: 0, outOfStockCount: 0 };
    const total = result?.filteredCount?.[0]?.count || 0;

    res.json({
      success: true,
      data: {
        products: result?.products || [],
        totalCount: stats.totalCount,
        lowStockCount: stats.lowStockCount,
        outOfStockCount: stats.outOfStockCount,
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

router.get('/barcode/:code', async (req, res, next) => {
  try {
    const code = decodeURIComponent(req.params.code).trim().slice(0, 128);
    const product = await Product.findOne({
      storeId: req.storeId,
      isActive: true,
      $or: [{ barcode: code }, { sku: code.toUpperCase() }]
    }).lean();

    if (!product) {
      res.status(404).json({ success: false, message: 'No product found for this barcode or SKU' });
      return;
    }
    res.json({ success: true, data: product });
  } catch (err) {
    next(err);
  }
});

router.get('/lookup-external/:code', expensiveRateLimiter, async (req, res, next) => {
  try {
    const raw = decodeURIComponent(req.params.code).trim();
    if (!raw || raw.length > 512) {
      res.status(400).json({ success: false, message: 'Invalid barcode or QR payload' });
      return;
    }

    const existing = await Product.findOne({
      storeId: req.storeId,
      isActive: true,
      $or: [{ barcode: raw }, { sku: raw.toUpperCase() }]
    }).lean();

    if (existing) {
      res.json({
        success: true,
        data: {
          foundInShop: true,
          source: 'shop',
          sourceLabel: 'Found in your shop inventory',
          product: existing,
          suggestion: {
            barcode: existing.barcode || raw,
            sku: existing.sku,
            name: existing.name,
            category: existing.category,
            unit: existing.unit,
            costPrice: existing.costPrice,
            sellingPrice: existing.sellingPrice,
            mrp: existing.mrp,
            gstRate: existing.gstRate,
            stock: existing.stock,
            minStock: existing.minStock
          }
        }
      });
      return;
    }

    const result = await lookupExternalBarcode(raw);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireRoles(['OWNER', 'MANAGER']), async (req, res, next) => {
  try {
    const payload = productSchema.parse(req.body);

    const [store, currentCount] = await Promise.all([
      Store.findById(req.storeId).select('subscription').lean(),
      Product.countDocuments({ storeId: req.storeId, isActive: true })
    ]);
    const planDef = SUBSCRIPTION_PLANS.find((p) => p.id === store?.subscription?.planId);
    if (planDef && planDef.productLimit > 0 && currentCount >= planDef.productLimit) {
      res.status(403).json({
        success: false,
        message: `Starter plan allows up to ${planDef.productLimit} products. Upgrade to Vyapaar Pro for unlimited items.`
      });
      return;
    }

    let supplierName = '';
    let supplierId: string | undefined;
    if (payload.supplierId && isValidObjectId(payload.supplierId)) {
      const sup = await Supplier.findOne({ _id: payload.supplierId, storeId: req.storeId })
        .select('_id name')
        .lean();
      if (sup) {
        supplierId = sup._id.toString();
        supplierName = sup.name;
      }
    }

    const product = await Product.create({
      ...payload,
      storeId: req.storeId,
      sku: payload.sku.trim().toUpperCase(),
      barcode: payload.barcode?.trim() || '',
      supplierId,
      supplierName,
      isActive: true
    });

    if (product.stock > 0) {
      await StockMovement.create({
        storeId: req.storeId,
        productId: product._id,
        productName: product.name,
        type: 'OPENING',
        qtyDelta: product.stock,
        stockAfter: product.stock,
        note: 'Initial stock added'
      });
    }

    res.status(201).json({ success: true, data: product });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', requireRoles(['OWNER', 'MANAGER']), async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid product ID' });
      return;
    }
    const payload = productSchema.partial().parse(req.body);
    const existing = await Product.findOne({ _id: req.params.id, storeId: req.storeId });
    if (!existing) {
      res.status(404).json({ success: false, message: 'Product not found' });
      return;
    }

    const previousStock = existing.stock;
    if (payload.sku) payload.sku = payload.sku.trim().toUpperCase();

    if (payload.supplierId !== undefined) {
      if (payload.supplierId && isValidObjectId(payload.supplierId)) {
        const sup = await Supplier.findOne({ _id: payload.supplierId, storeId: req.storeId })
          .select('_id name')
          .lean();
        existing.supplierId = sup?._id as any;
        existing.supplierName = sup?.name || '';
      } else {
        existing.supplierId = undefined;
        existing.supplierName = '';
      }
    }

    const { supplierId: _ignored, ...rest } = payload;
    Object.assign(existing, rest);
    await existing.save();

    if (payload.stock !== undefined && payload.stock !== previousStock) {
      const delta = payload.stock - previousStock;
      await StockMovement.create({
        storeId: req.storeId,
        productId: existing._id,
        productName: existing.name,
        type: delta > 0 ? 'ADJUST_IN' : 'ADJUST_OUT',
        qtyDelta: delta,
        stockAfter: existing.stock,
        note: 'Updated from product editor'
      });
    }

    res.json({ success: true, data: existing });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireRoles(['OWNER', 'MANAGER']), async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid product ID' });
      return;
    }
    const product = await Product.findOneAndUpdate(
      { _id: req.params.id, storeId: req.storeId, isActive: true },
      { $set: { isActive: false } },
      { new: true }
    );
    if (!product) {
      res.status(404).json({ success: false, message: 'Product not found' });
      return;
    }
    res.json({ success: true, message: 'Product removed from catalog' });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/adjust', requireRoles(['OWNER', 'MANAGER']), async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid product ID' });
      return;
    }
    const { type, quantity, note } = stockAdjustSchema.parse(req.body);
    const delta = type === 'ADJUST_IN' ? quantity : -quantity;

    const filter: Record<string, any> = { _id: req.params.id, storeId: req.storeId, isActive: true };
    if (delta < 0) {
      filter.stock = { $gte: quantity };
    }

    const updated = await Product.findOneAndUpdate(
      filter,
      { $inc: { stock: delta } },
      { new: true }
    );

    if (!updated) {
      res.status(400).json({
        success: false,
        message: delta < 0 ? 'Insufficient stock for stock-out adjustment' : 'Product not found'
      });
      return;
    }

    await StockMovement.create({
      storeId: req.storeId,
      productId: updated._id,
      productName: updated.name,
      type,
      qtyDelta: delta,
      stockAfter: updated.stock,
      note: note || (type === 'ADJUST_IN' ? 'Manual stock added' : 'Manual stock removed')
    });

    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/movements', async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid product ID' });
      return;
    }
    const movements = await StockMovement.find({
      storeId: req.storeId,
      productId: req.params.id
    })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    res.json({ success: true, data: movements });
  } catch (err) {
    next(err);
  }
});

export default router;

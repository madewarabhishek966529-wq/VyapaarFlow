import { Router } from 'express';
import {
  LANGUAGES,
  customerSchema,
  udhaarCreditSchema,
  udhaarPaymentSchema,
  type AppLanguage
} from '@vyapaarflow/shared';
import { Customer, Store, UdhaarEntry, isValidObjectId } from '../models';
import { buildWhatsAppReminder } from '../services/billing';

const router = Router();

router.get('/customers', async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const onlyWithUdhaar = req.query.onlyWithUdhaar === 'true';
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '100'), 10) || 100));

    const query: Record<string, any> = { storeId: req.storeId };
    if (onlyWithUdhaar) {
      query.udhaarBalance = { $gt: 0 };
    }
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { mobile: { $regex: escaped, $options: 'i' } }
      ];
    }

    const [customers, total] = await Promise.all([
      Customer.find(query)
        .sort({ udhaarBalance: -1, name: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Customer.countDocuments(query)
    ]);

    res.json({
      success: true,
      data: customers,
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

router.post('/customers', async (req, res, next) => {
  try {
    const payload = customerSchema.parse(req.body);
    const customer = await Customer.create({
      ...payload,
      storeId: req.storeId,
      totalPurchased: 0,
      udhaarBalance: 0
    });
    res.status(201).json({ success: true, data: customer });
  } catch (err) {
    next(err);
  }
});

router.put('/customers/:id', async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid customer ID' });
      return;
    }
    const payload = customerSchema.partial().parse(req.body);
    const updated = await Customer.findOneAndUpdate(
      { _id: req.params.id, storeId: req.storeId },
      { $set: payload },
      { new: true }
    );
    if (!updated) {
      res.status(404).json({ success: false, message: 'Customer not found' });
      return;
    }
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

router.get('/customers/:id/ledger', async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid customer ID' });
      return;
    }
    const [customer, entries] = await Promise.all([
      Customer.findOne({ _id: req.params.id, storeId: req.storeId }).lean(),
      UdhaarEntry.find({ storeId: req.storeId, customerId: req.params.id })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean()
    ]);
    if (!customer) {
      res.status(404).json({ success: false, message: 'Customer not found' });
      return;
    }
    res.json({ success: true, data: { customer, entries } });
  } catch (err) {
    next(err);
  }
});

router.get('/udhaar/summary', async (req, res, next) => {
  try {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86400_000);
    const [customers, recentPayments] = await Promise.all([
      Customer.find({ storeId: req.storeId }).select('udhaarBalance').lean(),
      UdhaarEntry.find({
        storeId: req.storeId,
        type: 'PAYMENT',
        createdAt: { $gte: thirtyDaysAgo }
      })
        .select('amount')
        .lean()
    ]);

    const totalReceivable = customers.reduce((sum, c) => sum + (c.udhaarBalance || 0), 0);
    const pendingCustomersCount = customers.filter((c) => c.udhaarBalance > 0).length;
    const totalCollected30d = recentPayments.reduce((sum, e) => sum + (e.amount || 0), 0);

    res.json({
      success: true,
      data: {
        totalReceivable: Math.round(totalReceivable * 100) / 100,
        pendingCustomersCount,
        totalCustomers: customers.length,
        totalCollected30d: Math.round(totalCollected30d * 100) / 100
      }
    });
  } catch (err) {
    next(err);
  }
});

router.get('/udhaar/queue', async (req, res, next) => {
  try {
    const customers = await Customer.find({
      storeId: req.storeId,
      udhaarBalance: { $gt: 0 }
    })
      .sort({ udhaarBalance: -1 })
      .lean();

    const entries = await UdhaarEntry.find({
      storeId: req.storeId,
      customerId: { $in: customers.map((c) => c._id) }
    })
      .select('customerId type createdAt')
      .sort({ createdAt: -1 })
      .lean();

    const lastEntryMap = new Map<string, Date>();
    const oldestCreditMap = new Map<string, Date>();
    for (const e of entries) {
      const cid = e.customerId.toString();
      if (!lastEntryMap.has(cid)) {
        lastEntryMap.set(cid, new Date(e.createdAt));
      }
      if (e.type === 'CREDIT') {
        oldestCreditMap.set(cid, new Date(e.createdAt));
      }
    }

    const now = Date.now();
    const queue = customers
      .map((customer) => {
        const cid = customer._id.toString();
        const refDate =
          oldestCreditMap.get(cid) || lastEntryMap.get(cid) || new Date(customer.createdAt);
        const daysPending = Math.max(0, Math.floor((now - refDate.getTime()) / 86400_000));
        const limitRatio =
          customer.creditLimit > 0 ? customer.udhaarBalance / customer.creditLimit : 0;

        let riskLevel: 'PROMPT' | 'FOLLOW_UP' | 'OVERDUE' = 'PROMPT';
        if (daysPending >= 7 || limitRatio >= 0.7) {
          riskLevel = 'OVERDUE';
        } else if (daysPending >= 3 || limitRatio >= 0.4) {
          riskLevel = 'FOLLOW_UP';
        }

        return {
          customer,
          daysPending,
          lastActivityDate: (lastEntryMap.get(cid) || refDate).toISOString(),
          riskLevel
        };
      })
      .sort((a, b) => {
        const rank = { OVERDUE: 0, FOLLOW_UP: 1, PROMPT: 2 };
        return (
          rank[a.riskLevel] - rank[b.riskLevel] ||
          b.customer.udhaarBalance - a.customer.udhaarBalance
        );
      });

    res.json({ success: true, data: queue });
  } catch (err) {
    next(err);
  }
});

router.post('/udhaar/credit', async (req, res, next) => {
  try {
    const { customerId, amount, note } = udhaarCreditSchema.parse(req.body);
    if (!isValidObjectId(customerId)) {
      res.status(400).json({ success: false, message: 'Invalid customer ID' });
      return;
    }

    const customer = await Customer.findOneAndUpdate(
      { _id: customerId, storeId: req.storeId },
      { $inc: { udhaarBalance: amount } },
      { new: true }
    );
    if (!customer) {
      res.status(404).json({ success: false, message: 'Customer not found' });
      return;
    }

    const roundedBal = Math.round(customer.udhaarBalance * 100) / 100;
    const entry = await UdhaarEntry.create({
      storeId: req.storeId,
      customerId: customer._id,
      type: 'CREDIT',
      amount,
      balanceAfter: roundedBal,
      note: note || 'Manual khata credit added'
    });

    res.status(201).json({ success: true, data: { customer, entry } });
  } catch (err) {
    next(err);
  }
});

router.post('/udhaar/payment', async (req, res, next) => {
  try {
    const { customerId, amount, paymentMode, note } = udhaarPaymentSchema.parse(req.body);
    if (!isValidObjectId(customerId)) {
      res.status(400).json({ success: false, message: 'Invalid customer ID' });
      return;
    }

    // Atomic conditional decrement prevents concurrent overdrafts
    const customer = await Customer.findOneAndUpdate(
      { _id: customerId, storeId: req.storeId, udhaarBalance: { $gte: amount } },
      { $inc: { udhaarBalance: -amount } },
      { new: true }
    );

    if (!customer) {
      const existing = await Customer.findOne({ _id: customerId, storeId: req.storeId })
        .select('udhaarBalance')
        .lean();
      if (!existing) {
        res.status(404).json({ success: false, message: 'Customer not found' });
        return;
      }
      res.status(400).json({
        success: false,
        message: `Payment exceeds pending Udhaar balance of ₹${existing.udhaarBalance}`
      });
      return;
    }

    const roundedBal = Math.max(0, Math.round(customer.udhaarBalance * 100) / 100);
    const entry = await UdhaarEntry.create({
      storeId: req.storeId,
      customerId: customer._id,
      type: 'PAYMENT',
      amount,
      balanceAfter: roundedBal,
      paymentMode,
      note: note || `Payment received via ${paymentMode}`
    });

    res.status(201).json({
      success: true,
      message: `Recorded ₹${amount} payment from ${customer.name}`,
      data: { customer, entry }
    });
  } catch (err) {
    next(err);
  }
});

router.get('/udhaar/reminder/:customerId', async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.customerId)) {
      res.status(400).json({ success: false, message: 'Invalid customer ID' });
      return;
    }
    const [customer, store] = await Promise.all([
      Customer.findOne({ _id: req.params.customerId, storeId: req.storeId }).lean(),
      Store.findById(req.storeId).lean()
    ]);
    if (!customer || !store) {
      res.status(404).json({ success: false, message: 'Customer not found' });
      return;
    }
    const rawLang = String(req.query.lang || store.language || 'en');
    const lang: AppLanguage = (LANGUAGES as readonly string[]).includes(rawLang)
      ? (rawLang as AppLanguage)
      : 'en';

    const reminder = buildWhatsAppReminder(store, customer, lang);
    res.json({ success: true, data: reminder });
  } catch (err) {
    next(err);
  }
});

export default router;

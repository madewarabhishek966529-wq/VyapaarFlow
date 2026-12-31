import { Router } from 'express';
import {
  SUBSCRIPTION_PLANS,
  storeUpdateSchema,
  subscriptionChangeSchema
} from '@vyapaarflow/shared';
import { Product, Store } from '../models';
import { requireRoles } from '../middleware/auth';

const router = Router();

router.get('/store', async (req, res, next) => {
  try {
    const [store, activeProductsCount] = await Promise.all([
      Store.findById(req.storeId).lean(),
      Product.countDocuments({ storeId: req.storeId, isActive: true })
    ]);
    if (!store) {
      res.status(404).json({ success: false, message: 'Store not found' });
      return;
    }
    res.json({ success: true, data: { ...store, activeProductsCount } });
  } catch (err) {
    next(err);
  }
});

router.put('/store', requireRoles(['OWNER', 'MANAGER']), async (req, res, next) => {
  try {
    const payload = storeUpdateSchema.parse(req.body);
    const updated = await Store.findByIdAndUpdate(
      req.storeId,
      { $set: payload },
      { new: true, runValidators: true }
    ).lean();
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

router.get('/subscriptions', async (req, res, next) => {
  try {
    const [store, activeProductsCount] = await Promise.all([
      Store.findById(req.storeId).lean(),
      Product.countDocuments({ storeId: req.storeId, isActive: true })
    ]);
    if (!store) {
      res.status(404).json({ success: false, message: 'Store not found' });
      return;
    }
    const currentPlan =
      SUBSCRIPTION_PLANS.find((p) => p.id === store.subscription?.planId) || SUBSCRIPTION_PLANS[0];

    res.json({
      success: true,
      data: {
        plans: SUBSCRIPTION_PLANS,
        current: store.subscription,
        currentPlanDef: currentPlan,
        usage: {
          activeProducts: activeProductsCount,
          productLimit: currentPlan.productLimit
        }
      }
    });
  } catch (err) {
    next(err);
  }
});

router.post('/subscriptions/activate', requireRoles(['OWNER']), async (req, res, next) => {
  try {
    const { planId, cycle } = subscriptionChangeSchema.parse(req.body);
    const plan = SUBSCRIPTION_PLANS.find((p) => p.id === planId);
    if (!plan) {
      res.status(400).json({ success: false, message: 'Invalid subscription plan' });
      return;
    }

    const amount = cycle === 'YEARLY' ? plan.yearlyPrice : plan.monthlyPrice;
    const now = new Date();
    const durationDays = cycle === 'YEARLY' ? 365 : 30;
    const renewsAt = new Date(now.getTime() + durationDays * 86400_000);
    const reference = `SUB-${now.getFullYear()}-${String(Date.now()).slice(-6)}`;

    const store = await Store.findById(req.storeId);
    if (!store) {
      res.status(404).json({ success: false, message: 'Store not found' });
      return;
    }

    store.subscription = {
      planId,
      cycle,
      status: 'ACTIVE',
      activatedAt: now,
      renewsAt,
      history: [
        { planId, cycle, amount, activatedAt: now, reference },
        ...(store.subscription?.history || [])
      ].slice(0, 20) as any
    };

    await store.save();
    res.json({
      success: true,
      message: `${plan.name} plan activated`,
      data: store.subscription
    });
  } catch (err) {
    next(err);
  }
});

export default router;

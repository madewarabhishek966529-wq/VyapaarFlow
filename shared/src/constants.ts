export const GST_SLABS = [0, 5, 12, 18, 28] as const;
export type GstSlab = (typeof GST_SLABS)[number];

export const UNITS = ['pcs', 'kg', 'gm', 'ltr', 'ml', 'pkt', 'box', 'bag', 'dozen'] as const;
export type ProductUnit = (typeof UNITS)[number];

export const PRODUCT_CATEGORIES = [
  'Grains & Cereals',
  'Oils & Ghee',
  'Spices & Masalas',
  'Dairy & Bakery',
  'Snacks & Beverages',
  'Household & Cleaning',
  'Personal Care',
  'General'
] as const;

export const PAYMENT_MODES = ['CASH', 'UPI', 'CARD', 'UDHAAR', 'SPLIT'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export const EXPENSE_CATEGORIES = [
  'Rent',
  'Electricity',
  'Salary',
  'Transport',
  'Packaging',
  'Maintenance',
  'Misc'
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const LANGUAGES = ['en', 'hi', 'mr'] as const;
export type AppLanguage = (typeof LANGUAGES)[number];

export const USER_ROLES = ['OWNER', 'MANAGER', 'CASHIER'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const SPLIT_PAID_METHODS = ['CASH', 'UPI', 'CARD'] as const;
export type SplitPaidMethod = (typeof SPLIT_PAID_METHODS)[number];

export const PLAN_IDS = ['FREE', 'PRO', 'BUSINESS'] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export interface SubscriptionPlanDef {
  id: PlanId;
  name: string;
  tagline: string;
  monthlyPrice: number;
  yearlyPrice: number;
  productLimit: number; // -1 means unlimited
  features: string[];
}

export const SUBSCRIPTION_PLANS: SubscriptionPlanDef[] = [
  {
    id: 'FREE',
    name: 'Starter',
    tagline: 'For small neighborhood counters getting started',
    monthlyPrice: 0,
    yearlyPrice: 0,
    productLimit: 25,
    features: [
      'Up to 25 catalog products',
      'Fast counter billing & digital receipts',
      'Basic stock & low-stock alerts',
      'English, Hindi & Marathi interface'
    ]
  },
  {
    id: 'PRO',
    name: 'Vyapaar Pro',
    tagline: 'Complete khata, GST invoicing & profit tracking',
    monthlyPrice: 199,
    yearlyPrice: 1990,
    productLimit: -1,
    features: [
      'Unlimited products & barcode scanning',
      'Customer Udhaar khata & payment ledger',
      '1-click WhatsApp payment reminders with UPI',
      'Sales, GST slab & Net Profit analytics + CSV'
    ]
  },
  {
    id: 'BUSINESS',
    name: 'Vyapaar Business',
    tagline: 'For busy supermarkets, wholesalers & multi-staff shops',
    monthlyPrice: 499,
    yearlyPrice: 4990,
    productLimit: -1,
    features: [
      'Everything in Vyapaar Pro',
      'Supplier purchase bills & payable tracking',
      'Priority backup & multi-counter readiness',
      'Dedicated onboarding & GST report exports'
    ]
  }
];

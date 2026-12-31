import type {
  AppLanguage,
  ExpenseCategory,
  PaymentMode,
  PlanId,
  SplitPaidMethod,
  UserRole
} from './constants';

export interface AuthUserProfile {
  _id: string;
  name: string;
  email: string;
  role: UserRole;
  storeId: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PlanBillingRecord {
  planId: PlanId;
  cycle: 'MONTHLY' | 'YEARLY';
  amount: number;
  activatedAt: string;
  reference: string;
}

export interface StoreProfile {
  _id: string;
  name: string;
  ownerName: string;
  mobile: string;
  email: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  gstin: string;
  upiId: string;
  upiName: string;
  invoicePrefix: string;
  nextInvoiceNumber: number;
  footerNote: string;
  language: AppLanguage;
  subscription: {
    planId: PlanId;
    cycle: 'MONTHLY' | 'YEARLY';
    status: 'ACTIVE' | 'TRIAL';
    activatedAt: string;
    renewsAt: string;
    history: PlanBillingRecord[];
  };
}

export interface Product {
  _id: string;
  storeId: string;
  name: string;
  sku: string;
  barcode?: string;
  category: string;
  unit: string;
  costPrice: number;
  sellingPrice: number;
  mrp: number;
  gstRate: number;
  stock: number;
  minStock: number;
  supplierId?: string;
  supplierName?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type StockMovementType =
  | 'OPENING'
  | 'SALE'
  | 'RETURN'
  | 'PURCHASE'
  | 'ADJUST_IN'
  | 'ADJUST_OUT';

export interface StockMovement {
  _id: string;
  storeId: string;
  productId: string;
  productName: string;
  type: StockMovementType;
  qtyDelta: number;
  stockAfter: number;
  note?: string;
  reference?: string;
  createdAt: string;
}

export interface Customer {
  _id: string;
  storeId: string;
  name: string;
  mobile: string;
  address?: string;
  creditLimit: number;
  totalPurchased: number;
  udhaarBalance: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UdhaarEntry {
  _id: string;
  storeId: string;
  customerId: string;
  type: 'CREDIT' | 'PAYMENT';
  amount: number;
  balanceAfter: number;
  paymentMode?: PaymentMode;
  invoiceNumber?: string;
  note?: string;
  createdAt: string;
}

export interface SaleItem {
  productId: string;
  productName: string;
  sku: string;
  unit: string;
  quantity: number;
  costPrice: number;
  unitPrice: number;
  mrp: number;
  discountPercent: number;
  discountAmount: number;
  gstRate: number;
  taxableValue: number;
  gstAmount: number;
  lineTotal: number;
}

export interface Sale {
  _id: string;
  storeId: string;
  invoiceNumber: string;
  items: SaleItem[];
  subtotal: number;
  billDiscountPercent: number;
  billDiscountAmount: number;
  gstTotal: number;
  roundOff: number;
  grandTotal: number;
  cogsTotal: number;
  paymentMode: PaymentMode;
  splitPaidMethod?: SplitPaidMethod;
  idempotencyKey?: string;
  paidAmount: number;
  udhaarAmount: number;
  customerId?: string;
  customerName: string;
  customerMobile?: string;
  status: 'COMPLETED' | 'RETURNED';
  returnedAt?: string;
  createdAt: string;
}

export interface Supplier {
  _id: string;
  storeId: string;
  name: string;
  contactPerson?: string;
  mobile: string;
  gstin?: string;
  address?: string;
  totalPurchased: number;
  totalPaid: number;
  payableBalance: number;
  createdAt: string;
}

export interface SupplierPurchaseItem {
  productId: string;
  productName: string;
  unit: string;
  quantity: number;
  purchasePrice: number;
  lineTotal: number;
}

export interface SupplierTransaction {
  _id: string;
  storeId: string;
  supplierId: string;
  type: 'PURCHASE' | 'PAYMENT';
  invoiceNo?: string;
  items: SupplierPurchaseItem[];
  totalAmount: number;
  paidAmount: number;
  balanceAfter: number;
  paymentMode: 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CARD';
  note?: string;
  createdAt: string;
}

export interface Expense {
  _id: string;
  storeId: string;
  category: ExpenseCategory;
  title: string;
  amount: number;
  paymentMode: 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CARD';
  date: string;
  note?: string;
  createdAt: string;
}

export interface DailySeriesPoint {
  date: string;
  sales: number;
  profit: number;
  bills: number;
}

export interface GstSlabSummary {
  gstRate: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  totalTax: number;
  grossValue: number;
}

export interface AnalyticsOverview {
  todaySales: number;
  todayBills: number;
  periodRevenue: number;
  periodBills: number;
  periodCogs: number;
  grossProfit: number;
  periodExpenses: number;
  netProfit: number;
  profitMarginPercent: number;
  totalUdhaarDue: number;
  udhaarCustomerCount: number;
  totalSupplierPayable: number;
  lowStockCount: number;
  outOfStockCount: number;
  totalProducts: number;
  dailySeries: DailySeriesPoint[];
  paymentBreakdown: { mode: string; amount: number; count: number }[];
  gstSummary: GstSlabSummary[];
  lowStockProducts: Product[];
  topProducts: { productName: string; quantity: number; revenue: number }[];
  recentSales: Sale[];
}

export interface GallaDenominations {
  n500: number;
  n200: number;
  n100: number;
  n50: number;
  n20: number;
  n10: number;
  coins: number;
}

export interface GallaClosing {
  _id: string;
  storeId: string;
  date: string;
  openingCash: number;
  cashSales: number;
  udhaarCashIn: number;
  cashExpenses: number;
  supplierCashOut: number;
  expectedCash: number;
  denominations: GallaDenominations;
  countedCash: number;
  difference: number;
  note?: string;
  createdAt: string;
}

export interface GallaTodaySummary {
  date: string;
  suggestedOpeningCash: number;
  cashSales: number;
  udhaarCashIn: number;
  cashExpenses: number;
  supplierCashOut: number;
  netCashMovement: number;
  history: GallaClosing[];
}

export interface ReorderItem {
  productId: string;
  productName: string;
  sku: string;
  unit: string;
  currentStock: number;
  minStock: number;
  avgDailySales: number;
  daysLeft: number | null;
  suggestedQty: number;
  costPrice: number;
  estimatedCost: number;
  supplierId?: string;
  supplierName: string;
  supplierMobile?: string;
}

export interface SupplierReorderGroup {
  supplierId: string;
  supplierName: string;
  supplierMobile: string;
  estimatedTotal: number;
  items: ReorderItem[];
  whatsappMessage: string;
  whatsappUrl: string;
}

export interface DeadStockItem {
  productId: string;
  productName: string;
  sku: string;
  stock: number;
  unit: string;
  stockValue: number;
  daysSinceLastSale: number;
}

export interface ReorderCopilotData {
  urgentItems: ReorderItem[];
  supplierGroups: SupplierReorderGroup[];
  deadStock: DeadStockItem[];
  totalDeadStockValue: number;
}

export interface UdhaarQueueItem {
  customer: Customer;
  daysPending: number;
  lastActivityDate: string;
  riskLevel: 'PROMPT' | 'FOLLOW_UP' | 'OVERDUE';
}


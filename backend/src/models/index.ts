import mongoose, { Schema, Types } from 'mongoose';
import {
  EXPENSE_CATEGORIES,
  LANGUAGES,
  PAYMENT_MODES,
  PLAN_IDS,
  SPLIT_PAID_METHODS,
  USER_ROLES
} from '@vyapaarflow/shared';

const UserSchema = new Schema(
  {
    supabaseUserId: { type: String, trim: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true, unique: true, index: true },
    passwordHash: { type: String, default: '' },
    role: { type: String, enum: USER_ROLES, default: 'OWNER' },
    storeId: { type: Schema.Types.ObjectId, ref: 'Store', required: true, index: true },
    isActive: { type: Boolean, default: true },
    refreshTokenHash: { type: String, default: '' },
    resetTokenHash: { type: String, default: '' },
    resetTokenExpiresAt: { type: Date }
  },
  { timestamps: true }
);
UserSchema.index({ storeId: 1, role: 1 });
UserSchema.index(
  { supabaseUserId: 1 },
  { unique: true, partialFilterExpression: { supabaseUserId: { $type: 'string' } } }
);

const StoreSchema = new Schema(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    name: { type: String, required: true, trim: true },
    ownerName: { type: String, required: true, trim: true },
    mobile: { type: String, required: true, trim: true },
    email: { type: String, default: '', trim: true },
    address: { type: String, default: '' },
    city: { type: String, default: '' },
    state: { type: String, default: 'Maharashtra' },
    pincode: { type: String, default: '' },
    gstin: { type: String, default: '', uppercase: true, trim: true },
    upiId: { type: String, default: '', trim: true },
    upiName: { type: String, default: '', trim: true },
    invoicePrefix: { type: String, default: 'VF-' },
    nextInvoiceNumber: { type: Number, default: 1001, min: 1 },
    footerNote: { type: String, default: 'Thank you for shopping with us.' },
    language: { type: String, enum: LANGUAGES, default: 'en' },
    subscription: {
      planId: { type: String, enum: PLAN_IDS, default: 'PRO' },
      cycle: { type: String, enum: ['MONTHLY', 'YEARLY'], default: 'MONTHLY' },
      status: { type: String, enum: ['ACTIVE', 'TRIAL'], default: 'ACTIVE' },
      activatedAt: { type: Date, default: Date.now },
      renewsAt: { type: Date, default: () => new Date(Date.now() + 30 * 86400_000) },
      history: [
        {
          planId: { type: String, enum: PLAN_IDS, required: true },
          cycle: { type: String, enum: ['MONTHLY', 'YEARLY'], required: true },
          amount: { type: Number, required: true },
          activatedAt: { type: Date, default: Date.now },
          reference: { type: String, required: true }
        }
      ]
    }
  },
  { timestamps: true }
);

const ProductSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: 'Store', required: true, index: true },
    name: { type: String, required: true, trim: true },
    sku: { type: String, required: true, trim: true, uppercase: true },
    barcode: { type: String, trim: true, default: '' },
    category: { type: String, required: true, default: 'General' },
    unit: { type: String, required: true, default: 'pcs' },
    costPrice: { type: Number, required: true, min: 0 },
    sellingPrice: { type: Number, required: true, min: 0 },
    mrp: { type: Number, required: true, min: 0 },
    gstRate: { type: Number, required: true, min: 0, max: 28, default: 0 },
    stock: { type: Number, required: true, min: 0, default: 0 },
    minStock: { type: Number, required: true, min: 0, default: 5 },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier' },
    supplierName: { type: String, default: '' },
    isActive: { type: Boolean, default: true }
  },
  { timestamps: true }
);
ProductSchema.index({ storeId: 1, sku: 1 }, { unique: true });
ProductSchema.index({ storeId: 1, barcode: 1 });
ProductSchema.index({ storeId: 1, isActive: 1, name: 1 });
ProductSchema.index({ storeId: 1, isActive: 1, stock: 1 });

const StockMovementSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: 'Store', required: true, index: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
    productName: { type: String, required: true },
    type: {
      type: String,
      enum: ['OPENING', 'SALE', 'RETURN', 'PURCHASE', 'ADJUST_IN', 'ADJUST_OUT'],
      required: true
    },
    qtyDelta: { type: Number, required: true },
    stockAfter: { type: Number, required: true },
    note: { type: String, default: '' },
    reference: { type: String, default: '' }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
StockMovementSchema.index({ storeId: 1, productId: 1, createdAt: -1 });

const CustomerSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: 'Store', required: true, index: true },
    name: { type: String, required: true, trim: true },
    mobile: { type: String, required: true, trim: true },
    address: { type: String, default: '' },
    creditLimit: { type: Number, default: 10000, min: 0 },
    totalPurchased: { type: Number, default: 0, min: 0 },
    udhaarBalance: { type: Number, default: 0, min: 0 },
    notes: { type: String, default: '' }
  },
  { timestamps: true }
);
CustomerSchema.index({ storeId: 1, udhaarBalance: -1, name: 1 });
CustomerSchema.index({ storeId: 1, mobile: 1 });

const UdhaarEntrySchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: 'Store', required: true, index: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true, index: true },
    type: { type: String, enum: ['CREDIT', 'PAYMENT'], required: true },
    amount: { type: Number, required: true, min: 0.01 },
    balanceAfter: { type: Number, required: true, min: 0 },
    paymentMode: { type: String, enum: PAYMENT_MODES },
    invoiceNumber: { type: String, default: '' },
    note: { type: String, default: '' }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
UdhaarEntrySchema.index({ storeId: 1, customerId: 1, createdAt: -1 });
UdhaarEntrySchema.index({ storeId: 1, type: 1, createdAt: -1 });

const SaleItemSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true },
    sku: { type: String, required: true },
    unit: { type: String, required: true },
    quantity: { type: Number, required: true },
    costPrice: { type: Number, required: true },
    unitPrice: { type: Number, required: true },
    mrp: { type: Number, required: true },
    discountPercent: { type: Number, default: 0 },
    discountAmount: { type: Number, default: 0 },
    gstRate: { type: Number, default: 0 },
    taxableValue: { type: Number, required: true },
    gstAmount: { type: Number, required: true },
    lineTotal: { type: Number, required: true }
  },
  { _id: false }
);

const SaleSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: 'Store', required: true, index: true },
    invoiceNumber: { type: String, required: true },
    idempotencyKey: { type: String },
    items: { type: [SaleItemSchema], required: true },
    subtotal: { type: Number, required: true },
    billDiscountPercent: { type: Number, default: 0 },
    billDiscountAmount: { type: Number, default: 0 },
    gstTotal: { type: Number, required: true },
    roundOff: { type: Number, default: 0 },
    grandTotal: { type: Number, required: true },
    cogsTotal: { type: Number, required: true },
    paymentMode: { type: String, enum: PAYMENT_MODES, required: true },
    splitPaidMethod: { type: String, enum: SPLIT_PAID_METHODS, default: 'CASH' },
    paidAmount: { type: Number, required: true, min: 0 },
    udhaarAmount: { type: Number, required: true, min: 0 },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer' },
    customerName: { type: String, default: 'Walk-in Customer' },
    customerMobile: { type: String, default: '' },
    status: { type: String, enum: ['COMPLETED', 'RETURNED'], default: 'COMPLETED' },
    returnedAt: { type: Date }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
SaleSchema.index({ storeId: 1, invoiceNumber: 1 }, { unique: true });
SaleSchema.index(
  { storeId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);
SaleSchema.index({ storeId: 1, status: 1, createdAt: -1 });
SaleSchema.index({ storeId: 1, customerId: 1, status: 1, createdAt: -1 });

const SupplierSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: 'Store', required: true, index: true },
    name: { type: String, required: true, trim: true },
    contactPerson: { type: String, default: '' },
    mobile: { type: String, required: true, trim: true },
    gstin: { type: String, default: '', uppercase: true, trim: true },
    address: { type: String, default: '' },
    totalPurchased: { type: Number, default: 0, min: 0 },
    totalPaid: { type: Number, default: 0, min: 0 },
    payableBalance: { type: Number, default: 0, min: 0 }
  },
  { timestamps: true }
);
SupplierSchema.index({ storeId: 1, payableBalance: -1, name: 1 });

const SupplierTransactionSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: 'Store', required: true, index: true },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true, index: true },
    type: { type: String, enum: ['PURCHASE', 'PAYMENT'], required: true },
    invoiceNo: { type: String, default: '' },
    items: [
      {
        productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
        productName: { type: String, required: true },
        unit: { type: String, required: true },
        quantity: { type: Number, required: true },
        purchasePrice: { type: Number, required: true },
        lineTotal: { type: Number, required: true }
      }
    ],
    totalAmount: { type: Number, required: true, min: 0 },
    paidAmount: { type: Number, required: true, min: 0 },
    balanceAfter: { type: Number, required: true, min: 0 },
    paymentMode: { type: String, enum: ['CASH', 'UPI', 'BANK_TRANSFER', 'CARD'], default: 'CASH' },
    note: { type: String, default: '' }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
SupplierTransactionSchema.index({ storeId: 1, supplierId: 1, createdAt: -1 });

const ExpenseSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: 'Store', required: true, index: true },
    category: { type: String, enum: EXPENSE_CATEGORIES, required: true },
    title: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 0.01 },
    paymentMode: { type: String, enum: ['CASH', 'UPI', 'BANK_TRANSFER', 'CARD'], default: 'CASH' },
    date: { type: Date, default: Date.now },
    note: { type: String, default: '' }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
ExpenseSchema.index({ storeId: 1, date: -1 });
ExpenseSchema.index({ storeId: 1, category: 1, date: -1 });

const GallaClosingSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: 'Store', required: true, index: true },
    date: { type: String, required: true },
    openingCash: { type: Number, required: true, min: 0 },
    cashSales: { type: Number, required: true, min: 0 },
    udhaarCashIn: { type: Number, required: true, min: 0 },
    cashExpenses: { type: Number, required: true, min: 0 },
    supplierCashOut: { type: Number, required: true, min: 0 },
    expectedCash: { type: Number, required: true },
    denominations: {
      n500: { type: Number, default: 0 },
      n200: { type: Number, default: 0 },
      n100: { type: Number, default: 0 },
      n50: { type: Number, default: 0 },
      n20: { type: Number, default: 0 },
      n10: { type: Number, default: 0 },
      coins: { type: Number, default: 0 }
    },
    countedCash: { type: Number, required: true, min: 0 },
    difference: { type: Number, required: true },
    note: { type: String, default: '' }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
GallaClosingSchema.index({ storeId: 1, createdAt: -1 });

export const User = mongoose.model('User', UserSchema);
export const Store = mongoose.model('Store', StoreSchema);
export const Product = mongoose.model('Product', ProductSchema);
export const StockMovement = mongoose.model('StockMovement', StockMovementSchema);
export const Customer = mongoose.model('Customer', CustomerSchema);
export const UdhaarEntry = mongoose.model('UdhaarEntry', UdhaarEntrySchema);
export const Sale = mongoose.model('Sale', SaleSchema);
export const Supplier = mongoose.model('Supplier', SupplierSchema);
export const SupplierTransaction = mongoose.model('SupplierTransaction', SupplierTransactionSchema);
export const Expense = mongoose.model('Expense', ExpenseSchema);
export const GallaClosing = mongoose.model('GallaClosing', GallaClosingSchema);

export function isValidObjectId(id: string): boolean {
  return Types.ObjectId.isValid(id);
}

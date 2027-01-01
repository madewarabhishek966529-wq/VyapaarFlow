import { z } from 'zod';
import {
  EXPENSE_CATEGORIES,
  LANGUAGES,
  PAYMENT_MODES,
  PLAN_IDS,
  SPLIT_PAID_METHODS,
  USER_ROLES
} from './constants';

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().email('Valid email address required').max(120),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128),
  shopName: z.string().trim().min(2, 'Shop name must be at least 2 characters').max(120),
  mobile: z.string().trim().min(7, 'Valid mobile number required').max(20),
  city: z.string().trim().max(80).optional(),
  turnstileToken: z.string().optional()
});

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email address required'),
  password: z.string().min(1, 'Password is required')
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Valid email address required'),
  turnstileToken: z.string().optional()
});

export const resetPasswordSchema = z.object({
  email: z.string().trim().email('Valid email address required'),
  token: z.string().min(16, 'Invalid reset token'),
  newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128)
});

export const createStaffSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(120),
  password: z.string().min(8).max(128),
  role: z.enum(USER_ROLES)
});

export const supabaseOnboardSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  shopName: z.string().trim().min(2, 'Shop name must be at least 2 characters').max(120),
  mobile: z.string().trim().min(7, 'Valid mobile number required').max(20),
  city: z.string().trim().max(80).optional()
});

export const storeUpdateSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  ownerName: z.string().min(2).max(80).optional(),
  mobile: z.string().min(7).max(20).optional(),
  email: z.string().email().or(z.literal('')).optional(),
  address: z.string().max(240).optional(),
  city: z.string().max(80).optional(),
  state: z.string().max(80).optional(),
  pincode: z.string().max(12).optional(),
  gstin: z.string().max(20).optional(),
  upiId: z.string().max(100).optional(),
  upiName: z.string().max(100).optional(),
  invoicePrefix: z.string().min(1).max(12).optional(),
  nextInvoiceNumber: z.number().int().min(1).optional(),
  footerNote: z.string().max(200).optional(),
  language: z.enum(LANGUAGES).optional()
});

export const productSchema = z.object({
  name: z.string().min(2).max(140),
  sku: z.string().min(1).max(40),
  barcode: z.string().max(64).optional().or(z.literal('')),
  category: z.string().min(1).max(60),
  unit: z.string().min(1).max(20),
  costPrice: z.number().min(0),
  sellingPrice: z.number().min(0),
  mrp: z.number().min(0),
  gstRate: z.number().min(0).max(28),
  stock: z.number().min(0),
  minStock: z.number().min(0).default(5),
  supplierId: z.string().optional().or(z.literal(''))
});

export const stockAdjustSchema = z.object({
  type: z.enum(['ADJUST_IN', 'ADJUST_OUT']),
  quantity: z.number().positive(),
  note: z.string().max(200).optional()
});

export const customerSchema = z.object({
  name: z.string().min(2).max(100),
  mobile: z.string().min(7).max(20),
  address: z.string().max(240).optional().or(z.literal('')),
  creditLimit: z.number().min(0).default(10000),
  notes: z.string().max(240).optional().or(z.literal(''))
});

export const udhaarCreditSchema = z.object({
  customerId: z.string().min(1),
  amount: z.number().positive(),
  note: z.string().max(200).optional()
});

export const udhaarPaymentSchema = z.object({
  customerId: z.string().min(1),
  amount: z.number().positive(),
  paymentMode: z.enum(['CASH', 'UPI', 'CARD']).default('CASH'),
  note: z.string().max(200).optional()
});

export const saleItemInputSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().positive(),
  discountPercent: z.number().min(0).max(100).default(0)
});

export const saleCreateSchema = z.object({
  items: z.array(saleItemInputSchema).min(1),
  billDiscountPercent: z.number().min(0).max(100).default(0),
  paymentMode: z.enum(PAYMENT_MODES),
  splitPaidMethod: z.enum(SPLIT_PAID_METHODS).optional(),
  idempotencyKey: z.string().trim().min(8).max(80).optional(),
  paidAmount: z.number().min(0).optional(),
  customerId: z.string().optional().or(z.literal('')),
  customerName: z.string().max(100).optional(),
  customerMobile: z.string().max(20).optional()
});

export const supplierSchema = z.object({
  name: z.string().min(2).max(120),
  contactPerson: z.string().max(80).optional().or(z.literal('')),
  mobile: z.string().min(7).max(20),
  gstin: z.string().max(20).optional().or(z.literal('')),
  address: z.string().max(240).optional().or(z.literal(''))
});

export const supplierPurchaseSchema = z.object({
  invoiceNo: z.string().max(50).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().positive(),
        purchasePrice: z.number().min(0)
      })
    )
    .min(1),
  paidAmount: z.number().min(0).default(0),
  paymentMode: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CARD']).default('CASH'),
  note: z.string().max(200).optional()
});

export const supplierPaymentSchema = z.object({
  amount: z.number().positive(),
  paymentMode: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CARD']).default('UPI'),
  note: z.string().max(200).optional()
});

export const expenseSchema = z.object({
  category: z.enum(EXPENSE_CATEGORIES),
  title: z.string().min(2).max(120),
  amount: z.number().positive(),
  paymentMode: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CARD']).default('CASH'),
  date: z.string().optional(),
  note: z.string().max(200).optional()
});

export const subscriptionChangeSchema = z.object({
  planId: z.enum(PLAN_IDS),
  cycle: z.enum(['MONTHLY', 'YEARLY']).default('MONTHLY')
});

export const gallaCloseSchema = z.object({
  openingCash: z.number().min(0),
  denominations: z.object({
    n500: z.number().int().min(0).default(0),
    n200: z.number().int().min(0).default(0),
    n100: z.number().int().min(0).default(0),
    n50: z.number().int().min(0).default(0),
    n20: z.number().int().min(0).default(0),
    n10: z.number().int().min(0).default(0),
    coins: z.number().min(0).default(0)
  }),
  note: z.string().max(240).optional()
});


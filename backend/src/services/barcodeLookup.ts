import { PRODUCT_CATEGORIES } from '@vyapaarflow/shared';
import { ENV } from '../config/env';
import { logger } from './logger';

export interface BarcodeLookupSuggestion {
  barcode: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  costPrice: number;
  sellingPrice: number;
  mrp: number;
  gstRate: number;
  stock: number;
  minStock: number;
}

export interface BarcodeLookupResult {
  foundInShop: boolean;
  source: 'shop' | 'qr' | 'openfoodfacts' | 'indian_catalog' | 'manual';
  sourceLabel: string;
  product?: any;
  suggestion: BarcodeLookupSuggestion;
}

// Built-in offline fallback catalog of common GS1 India (890...) retail products
const INDIAN_890_CATALOG: Record<
  string,
  Omit<BarcodeLookupSuggestion, 'barcode' | 'sku' | 'stock' | 'minStock'>
> = {
  '8901063162211': {
    name: 'Britannia Good Day Butter Cookies 200g',
    category: 'Snacks & Beverages',
    unit: 'pkt',
    costPrice: 34,
    sellingPrice: 38,
    mrp: 40,
    gstRate: 18
  },
  '8901491101837': {
    name: "Lay's India's Magic Masala Chips 50g",
    category: 'Snacks & Beverages',
    unit: 'pkt',
    costPrice: 17,
    sellingPrice: 20,
    mrp: 20,
    gstRate: 12
  },
  '8901030704222': {
    name: 'Brooke Bond Red Label Tea 500g',
    category: 'Snacks & Beverages',
    unit: 'pkt',
    costPrice: 235,
    sellingPrice: 265,
    mrp: 280,
    gstRate: 5
  },
  '8901396315001': {
    name: 'Dettol Original Germ Protection Soap 125g',
    category: 'Personal Care',
    unit: 'pcs',
    costPrice: 48,
    sellingPrice: 56,
    mrp: 60,
    gstRate: 18
  },
  '8901030865428': {
    name: 'Vim Dishwash Gel Lemon 500ml',
    category: 'Household & Cleaning',
    unit: 'pcs',
    costPrice: 92,
    sellingPrice: 108,
    mrp: 115,
    gstRate: 18
  },
  '8901262150118': {
    name: 'Amul Taaza Toned Milk 1L',
    category: 'Dairy & Bakery',
    unit: 'pkt',
    costPrice: 66,
    sellingPrice: 72,
    mrp: 74,
    gstRate: 0
  },
  '8901719110016': {
    name: 'Parle Monaco Salted Biscuits 200g',
    category: 'Snacks & Beverages',
    unit: 'pkt',
    costPrice: 30,
    sellingPrice: 35,
    mrp: 35,
    gstRate: 18
  },
  '8901233010127': {
    name: 'Cadbury Dairy Milk Chocolate 50g',
    category: 'Snacks & Beverages',
    unit: 'pcs',
    costPrice: 38,
    sellingPrice: 45,
    mrp: 45,
    gstRate: 18
  },
  '8901058000290': {
    name: 'Nescafe Classic Instant Coffee 100g',
    category: 'Snacks & Beverages',
    unit: 'box',
    costPrice: 295,
    sellingPrice: 340,
    mrp: 360,
    gstRate: 18
  },
  '8901396101017': {
    name: 'Harpic Powerplus Toilet Cleaner 500ml',
    category: 'Household & Cleaning',
    unit: 'pcs',
    costPrice: 88,
    sellingPrice: 102,
    mrp: 109,
    gstRate: 18
  },
  '8902080100018': {
    name: 'Bisleri Mineral Water 1L',
    category: 'Snacks & Beverages',
    unit: 'pcs',
    costPrice: 14,
    sellingPrice: 20,
    mrp: 20,
    gstRate: 18
  },
  '8901491103046': {
    name: 'Kurkure Masala Munch 75g',
    category: 'Snacks & Beverages',
    unit: 'pkt',
    costPrice: 17,
    sellingPrice: 20,
    mrp: 20,
    gstRate: 12
  }
};

// Bounded TTL cache for public non-private barcode metadata + lightweight circuit breaker
const MAX_CACHE_SIZE = 500;
const POSITIVE_TTL_MS = 24 * 60 * 60 * 1000;
const NEGATIVE_TTL_MS = 10 * 60 * 1000;
const externalCache = new Map<string, { value: BarcodeLookupSuggestion | null; expiresAt: number }>();

let consecutiveFailures = 0;
let circuitOpenUntil = 0;
const CIRCUIT_THRESHOLD = 3;
const CIRCUIT_COOLDOWN_MS = 60_000;

export function resetBarcodeLookupState(): void {
  externalCache.clear();
  consecutiveFailures = 0;
  circuitOpenUntil = 0;
}

export function getBarcodeCircuitState(): { consecutiveFailures: number; isOpen: boolean } {
  return {
    consecutiveFailures,
    isOpen: Date.now() < circuitOpenUntil
  };
}

function setCache(key: string, value: BarcodeLookupSuggestion | null): void {
  if (externalCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = externalCache.keys().next().value;
    if (oldestKey) externalCache.delete(oldestKey);
  }
  externalCache.set(key, {
    value,
    expiresAt: Date.now() + (value ? POSITIVE_TTL_MS : NEGATIVE_TTL_MS)
  });
}

function makeSku(name: string, barcode: string): string {
  const letters = name
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 3);
  const prefix = letters.length >= 2 ? letters : 'SKU';
  const suffix = barcode.replace(/\D/g, '').slice(-4) || String(Date.now()).slice(-4);
  return `${prefix}-${suffix}`;
}

export function inferCategoryAndGst(
  tags: string[] = [],
  name = ''
): { category: string; gstRate: number } {
  const joined = `${tags.join(' ')} ${name}`.toLowerCase();
  if (/(rice|atta|flour|wheat|dal|pulse|grain|cereal|poha|suji)/.test(joined)) {
    return { category: 'Grains & Cereals', gstRate: 5 };
  }
  if (/(oil|ghee|mustard|sunflower|groundnut)/.test(joined)) {
    return { category: 'Oils & Ghee', gstRate: 5 };
  }
  if (/(spice|masala|salt|turmeric|haldi|mirch|chilli|jeera|pepper)/.test(joined)) {
    return { category: 'Spices & Masalas', gstRate: joined.includes('salt') ? 0 : 5 };
  }
  if (/(milk|butter|cheese|paneer|curd|dahi|bread|bakery|dairy)/.test(joined)) {
    return { category: 'Dairy & Bakery', gstRate: joined.includes('milk') ? 0 : 12 };
  }
  if (/(soap|shampoo|toothpaste|colgate|dettol|cream|lotion|cosmetic|hygiene)/.test(joined)) {
    return { category: 'Personal Care', gstRate: 18 };
  }
  if (/(detergent|surf|cleaner|dishwash|vim|harpic|lizol|phenyl|household)/.test(joined)) {
    return { category: 'Household & Cleaning', gstRate: 18 };
  }
  if (
    /(biscuit|cookie|chips|noodle|maggi|tea|coffee|chocolate|drink|juice|water|snack|namkeen|beverage)/.test(
      joined
    )
  ) {
    return { category: 'Snacks & Beverages', gstRate: joined.includes('tea') ? 5 : 18 };
  }
  return { category: PRODUCT_CATEGORIES[PRODUCT_CATEGORIES.length - 1], gstRate: 5 };
}

export function inferUnit(quantityText = ''): string {
  const q = quantityText.toLowerCase();
  if (/\b\d+(\.\d+)?\s*kg\b/.test(q)) return 'bag';
  if (/\b\d+(\.\d+)?\s*(l|ltr|litre|liter)\b/.test(q)) return 'ltr';
  if (/\b\d+(\.\d+)?\s*ml\b/.test(q)) return 'pcs';
  if (/\b\d+(\.\d+)?\s*(g|gm|gram)\b/.test(q)) return 'pkt';
  return 'pcs';
}

export function parseStructuredQrPayload(raw: string): BarcodeLookupSuggestion | null {
  const trimmed = raw.trim();
  if (trimmed.length > 512) return null;
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed);
      if (obj && typeof obj.name === 'string' && obj.name.trim()) {
        const mrp = Number(obj.mrp || obj.sellingPrice || obj.price || 0);
        const sellingPrice = Number(obj.sellingPrice || obj.price || mrp || 0);
        const costPrice = Number(obj.costPrice || Math.round(sellingPrice * 0.85));
        const barcode = String(obj.barcode || obj.ean || obj.sku || '').slice(0, 64);
        const inferred = inferCategoryAndGst([], obj.name);
        return {
          barcode,
          sku: String(obj.sku || makeSku(obj.name, barcode))
            .slice(0, 40)
            .toUpperCase(),
          name: obj.name.trim().slice(0, 140),
          category: obj.category || inferred.category,
          unit: obj.unit || 'pcs',
          costPrice: Math.max(0, costPrice),
          sellingPrice: Math.max(0, sellingPrice),
          mrp: Math.max(0, mrp || sellingPrice),
          gstRate: Math.min(28, Math.max(0, Number(obj.gstRate ?? inferred.gstRate))),
          stock: Math.max(1, Number(obj.stock || 10)),
          minStock: Math.max(1, Number(obj.minStock || 5))
        };
      }
    } catch {
      return null;
    }
  }
  return null;
}

async function fetchWithRetry(url: string, timeoutMs = 3000): Promise<Response | null> {
  const maxAttempts = 2;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'VyapaarFlow-RetailPOS/1.0' }
      });
      if (res.status >= 500 && attempt < maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, 200 * Math.pow(2, attempt)));
        continue;
      }
      return res;
    } catch (err) {
      if (attempt < maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, 200 * Math.pow(2, attempt)));
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

export async function fetchOpenFoodFacts(
  code: string,
  allowInTest = false
): Promise<BarcodeLookupSuggestion | null> {
  if (ENV.isTest && !allowInTest) return null;

  const cached = externalCache.get(code);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  // Circuit breaker fast-fail during external outage
  if (Date.now() < circuitOpenUntil) {
    return null;
  }

  const endpoints = [
    `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,brands,quantity,categories_tags`,
    `https://world.openbeautyfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,brands,quantity,categories_tags`
  ];

  let sawTransportFailure = false;
  for (const url of endpoints) {
    try {
      const res = await fetchWithRetry(url, 3000);
      if (!res || !res.ok) continue;
      consecutiveFailures = 0;
      const json: any = await res.json();
      const prod = json?.product;
      const rawName = String(prod?.product_name || '').trim();
      if (!rawName) continue;

      const brand = String(prod?.brands || '').split(',')[0].trim();
      const qty = String(prod?.quantity || '').trim();
      const nameParts = [
        brand && !rawName.toLowerCase().includes(brand.toLowerCase()) ? brand : '',
        rawName,
        qty && !rawName.toLowerCase().includes(qty.toLowerCase()) ? qty : ''
      ].filter(Boolean);

      const fullName = nameParts.join(' ').slice(0, 120);
      const { category, gstRate } = inferCategoryAndGst(prod?.categories_tags || [], fullName);
      const suggestion: BarcodeLookupSuggestion = {
        barcode: code,
        sku: makeSku(fullName, code),
        name: fullName,
        category,
        unit: inferUnit(qty),
        costPrice: 0,
        sellingPrice: 0,
        mrp: 0,
        gstRate,
        stock: 10,
        minStock: 5
      };
      setCache(code, suggestion);
      return suggestion;
    } catch {
      sawTransportFailure = true;
    }
  }

  if (sawTransportFailure) {
    consecutiveFailures += 1;
    if (consecutiveFailures >= CIRCUIT_THRESHOLD) {
      circuitOpenUntil = Date.now() + CIRCUIT_COOLDOWN_MS;
      logger.warn('Open Food Facts circuit breaker opened', { cooldownMs: CIRCUIT_COOLDOWN_MS });
    }
  } else {
    consecutiveFailures = 0;
    setCache(code, null);
  }
  return null;
}

export async function lookupExternalBarcode(rawCode: string): Promise<BarcodeLookupResult> {
  const code = rawCode.trim().slice(0, 512);

  const qrSuggestion = parseStructuredQrPayload(code);
  if (qrSuggestion) {
    return {
      foundInShop: false,
      source: 'qr',
      sourceLabel: 'Auto-filled from QR code',
      suggestion: qrSuggestion
    };
  }

  const localIndian = INDIAN_890_CATALOG[code];
  if (localIndian) {
    return {
      foundInShop: false,
      source: 'indian_catalog',
      sourceLabel: 'Auto-filled from GS1 India (890) catalog',
      suggestion: {
        barcode: code,
        sku: makeSku(localIndian.name, code),
        ...localIndian,
        stock: 10,
        minStock: 5
      }
    };
  }

  const offSuggestion = await fetchOpenFoodFacts(code);
  if (offSuggestion) {
    return {
      foundInShop: false,
      source: 'openfoodfacts',
      sourceLabel: 'Auto-filled from Open Food Facts (enter price)',
      suggestion: offSuggestion
    };
  }

  const isIndiaPrefix = code.startsWith('890');
  return {
    foundInShop: false,
    source: 'manual',
    sourceLabel: isIndiaPrefix
      ? 'GS1 India (890) barcode detected — enter product name & price'
      : 'New barcode scanned — enter product name & price',
    suggestion: {
      barcode: code.slice(0, 64),
      sku: makeSku('ITEM', code),
      name: '',
      category: 'General',
      unit: 'pcs',
      costPrice: 0,
      sellingPrice: 0,
      mrp: 0,
      gstRate: 5,
      stock: 10,
      minStock: 5
    }
  };
}

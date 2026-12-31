import type { PaymentMode } from './constants';
import type { Customer, Product } from './types';

export interface ParsedVoiceLine {
  product: Product;
  quantity: number;
  matchedText: string;
  confidence: number;
}

export interface UnmatchedVoiceLine {
  rawText: string;
  suggestedName: string;
  suggestedQuantity: number;
}

export interface VoiceBillParseResult {
  items: ParsedVoiceLine[];
  unmatched: string[];
  unmatchedDetails: UnmatchedVoiceLine[];
  detectedCustomer?: Customer;
  detectedPaymentMode?: PaymentMode;
}

// Spoken numbers across English, Hinglish, Hindi Devanagari, and Marathi Devanagari
const NUMBER_WORDS: Record<string, number> = {
  // Fractional Indian retail measures
  half: 0.5,
  aadha: 0.5,
  adha: 0.5,
  ardha: 0.5,
  'आधा': 0.5,
  'अर्धा': 0.5,
  quarter: 0.25,
  pav: 0.25,
  paav: 0.25,
  'पाव': 0.25,
  dedh: 1.5,
  deed: 1.5,
  'डेढ़': 1.5,
  'दीड': 1.5,
  dhai: 2.5,
  adich: 2.5,
  'ढाई': 2.5,
  'अडीच': 2.5,
  // 1-20
  a: 1,
  an: 1,
  one: 1,
  ek: 1,
  'एक': 1,
  two: 2,
  do: 2,
  don: 2,
  'दो': 2,
  'दोन': 2,
  three: 3,
  teen: 3,
  tin: 3,
  'तीन': 3,
  four: 4,
  char: 4,
  chaar: 4,
  'चार': 4,
  five: 5,
  panch: 5,
  paanch: 5,
  pach: 5,
  'पांच': 5,
  'पाँच': 5,
  'पाच': 5,
  six: 6,
  chhe: 6,
  chah: 6,
  saha: 6,
  'छह': 6,
  'सहा': 6,
  seven: 7,
  saat: 7,
  sat: 7,
  'सात': 7,
  eight: 8,
  aath: 8,
  ath: 8,
  'आठ': 8,
  nine: 9,
  nau: 9,
  nav: 9,
  'नौ': 9,
  'नऊ': 9,
  ten: 10,
  das: 10,
  daha: 10,
  'दस': 10,
  'दहा': 10,
  twelve: 12,
  barah: 12,
  bara: 12,
  dozen: 12,
  darjan: 12,
  'बारह': 12,
  'बारा': 12,
  fifteen: 15,
  pandrah: 15,
  pandhra: 15,
  twenty: 20,
  bees: 20,
  vis: 20
};

// Common Indian retail synonyms (Hindi / Marathi / Hinglish -> English catalog tokens)
const GROCERY_ALIASES: Record<string, string[]> = {
  atta: ['atta', 'flour', 'aashirvaad', 'chakki'],
  aata: ['atta', 'aashirvaad'],
  'आटा': ['atta', 'aashirvaad'],
  'पीठ': ['atta', 'aashirvaad'],
  'गव्हाचे': ['atta', 'aashirvaad'],
  tel: ['oil', 'sunflower', 'fortune'],
  'तेल': ['oil', 'sunflower', 'fortune'],
  oil: ['oil', 'sunflower', 'fortune'],
  namak: ['salt', 'tata'],
  meeth: ['salt', 'tata'],
  mith: ['salt', 'tata'],
  'नमक': ['salt', 'tata'],
  'मीठ': ['salt', 'tata'],
  chawal: ['rice', 'basmati'],
  tandul: ['rice', 'basmati'],
  taandul: ['rice', 'basmati'],
  'चावल': ['rice', 'basmati'],
  'तांदूळ': ['rice', 'basmati'],
  maggi: ['maggi', 'noodles'],
  maggie: ['maggi', 'noodles'],
  'मैगी': ['maggi', 'noodles'],
  'मॅगी': ['maggi', 'noodles'],
  makkhan: ['butter', 'amul'],
  makhan: ['butter', 'amul'],
  loni: ['butter', 'amul'],
  'मक्खन': ['butter', 'amul'],
  'लोणी': ['butter', 'amul'],
  'बटर': ['butter', 'amul'],
  biscuit: ['parle', 'biscuits'],
  biskut: ['parle', 'biscuits'],
  parle: ['parle', 'biscuits'],
  'बिस्किट': ['parle', 'biscuits'],
  'पारले': ['parle', 'biscuits'],
  surf: ['surf', 'excel', 'wash'],
  detergent: ['surf', 'excel'],
  'सर्फ': ['surf', 'excel'],
  colgate: ['colgate', 'teeth'],
  paste: ['colgate', 'teeth'],
  toothpaste: ['colgate', 'teeth'],
  'कोलगेट': ['colgate', 'teeth'],
  haldi: ['haldi', 'everest', 'turmeric'],
  halad: ['haldi', 'everest', 'turmeric'],
  'हल्दी': ['haldi', 'everest'],
  'हळद': ['haldi', 'everest'],
  chai: ['tea', 'tata', 'agni'],
  chaha: ['tea', 'tata', 'agni'],
  patti: ['tea', 'tata'],
  'चाय': ['tea', 'tata'],
  'चहा': ['tea', 'tata'],
  mirch: ['mirch', 'mdh', 'deggi'],
  mirchi: ['mirch', 'mdh'],
  tikhat: ['mirch', 'mdh'],
  'मिर्च': ['mirch', 'mdh'],
  'तिखट': ['mirch', 'mdh'],
  ghee: ['ghee', 'gowardhan'],
  tup: ['ghee', 'gowardhan'],
  toop: ['ghee', 'gowardhan'],
  'घी': ['ghee', 'gowardhan'],
  'तूप': ['ghee', 'gowardhan'],
  bhujia: ['bhujia', 'haldiram'],
  sev: ['bhujia', 'haldiram'],
  namkeen: ['bhujia', 'haldiram'],
  'भुजिया': ['bhujia', 'haldiram'],
  'शेव': ['bhujia', 'haldiram']
};

const STOP_WORDS = new Set([
  'kg',
  'kilo',
  'kilogram',
  'gm',
  'gram',
  'grams',
  'ltr',
  'liter',
  'litre',
  'ml',
  'pkt',
  'packet',
  'packets',
  'pack',
  'packs',
  'box',
  'boxes',
  'bag',
  'bags',
  'pcs',
  'piece',
  'pieces',
  'bottle',
  'bottles',
  'pishvi',
  'thaili',
  'dabba',
  'kilogram',
  'ka',
  'ke',
  'ki',
  'ko',
  'pe',
  'par',
  'mein',
  'me',
  'se',
  'daal',
  'dal',
  'daalo',
  'dalo',
  'do',
  'de',
  'dena',
  'dya',
  'kara',
  'karo',
  'banao',
  'bill',
  'add',
  'please',
  'put',
  'on',
  'for',
  'to',
  'in',
  'the',
  'of',
  'cha',
  'chi',
  'che',
  'la',
  'madhe',
  'वर',
  'मध्ये',
  'टाका',
  'द्या',
  'कर',
  'करा',
  'बनाओ',
  'डाल',
  'दो',
  'में',
  'पर',
  'का',
  'की',
  'के',
  'पैकेट',
  'किलो',
  'पिशवी',
  'डब्बा',
  'नग',
  'खाते',
  'खात्यात',
  'बिलात'
]);

const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9'
};

function normalizeText(raw: string): string {
  return raw
    .replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d] || d)
    .toLowerCase()
    .replace(/[.,;!?|/\\()]+/g, ' , ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNumberToken(token: string): number | null {
  if (/^\d+(\.\d+)?$/.test(token)) {
    const n = parseFloat(token);
    return n > 0 ? n : null;
  }
  if (NUMBER_WORDS[token] !== undefined) {
    return NUMBER_WORDS[token];
  }
  return null;
}

function detectPaymentMode(normalized: string): PaymentMode | undefined {
  if (/(udhaar|udhar|udhari|khata|credit|उधार|उधारी|खाता|खात्यात)/.test(normalized)) {
    return 'UDHAAR';
  }
  if (/(upi|gpay|google pay|phonepe|paytm|bhim|यूपीआई)/.test(normalized)) {
    return 'UPI';
  }
  if (/(cash|nakad|rokh|नकद|रोख)/.test(normalized)) {
    return 'CASH';
  }
  if (/(card|swipe|debit|कार्ड)/.test(normalized)) {
    return 'CARD';
  }
  return undefined;
}

function detectCustomer(normalized: string, customers: Customer[]): Customer | undefined {
  for (const cust of customers) {
    const full = cust.name.toLowerCase();
    const first = full.split(/\s+/)[0];
    if (full.length >= 3 && normalized.includes(full)) {
      return cust;
    }
    if (first.length >= 3 && new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(normalized)) {
      return cust;
    }
  }
  return undefined;
}

function expandTokens(words: string[]): string[] {
  const expanded: string[] = [];
  for (const w of words) {
    if (STOP_WORDS.has(w)) continue;
    expanded.push(w);
    const aliases = GROCERY_ALIASES[w];
    if (aliases) expanded.push(...aliases);
  }
  return Array.from(new Set(expanded));
}

function scoreProductMatch(queryTokens: string[], product: Product): number {
  if (queryTokens.length === 0) return 0;
  const prodText = `${product.name} ${product.sku} ${product.category}`.toLowerCase();
  // Unicode-aware split so newly added Hindi/Marathi product names match directly
  const prodTokens = prodText.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

  let hits = 0;
  for (const qt of queryTokens) {
    if (qt.length < 2) continue;
    if (prodTokens.includes(qt)) {
      hits += 2;
    } else if (prodTokens.some((pt) => pt.startsWith(qt) || (qt.length >= 4 && pt.includes(qt)))) {
      hits += 1.4;
    } else if (prodText.includes(qt)) {
      hits += 1;
    }
  }
  if (hits === 0) return 0;
  return hits / Math.max(1, queryTokens.length);
}

/**
 * Parses natural spoken or typed multi-item billing phrases in English, Hindi, Marathi, or Hinglish.
 * Example: "2 maggi, 1 kilo tata salt, aadha butter, Amit ke udhaar mein daal do"
 */
export function parseVoiceBillCommand(
  rawTranscript: string,
  products: Product[],
  customers: Customer[] = []
): VoiceBillParseResult {
  const normalized = normalizeText(rawTranscript);
  if (!normalized) {
    return { items: [], unmatched: [], unmatchedDetails: [] };
  }

  const detectedPaymentMode = detectPaymentMode(normalized);
  const detectedCustomer = detectCustomer(normalized, customers);

  // Strip detected customer name & payment trigger words so they don't pollute item matching
  let cleaned = normalized;
  if (detectedCustomer) {
    for (const part of detectedCustomer.name.toLowerCase().split(/\s+/)) {
      if (part.length >= 3) {
        cleaned = cleaned.replace(new RegExp(`\\b${part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g'), ' ');
      }
    }
  }
  cleaned = cleaned.replace(
    /\b(udhaar|udhar|udhari|khata|credit|upi|gpay|phonepe|paytm|cash|nakad|rokh|card)\b/g,
    ' '
  );
  cleaned = cleaned.replace(/(उधार|उधारी|खाता|खात्यात|नकद|रोख|कार्ड)/g, ' ');

  // Split by explicit separators first
  const roughClauses = cleaned
    .split(/\s*(?:,|\+|&|\band\b|\baur\b|\bani\b|और|आणि)\s*/i)
    .map((c) => c.trim())
    .filter(Boolean);

  // Further split clauses that contain multiple "<qty> <item>" pairs without commas
  const segments: string[] = [];
  for (const clause of roughClauses) {
    const words = clause.split(/\s+/).filter(Boolean);
    let current: string[] = [];
    let seenNonNumber = false;

    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const isNum = parseNumberToken(w) !== null;
      // Avoid splitting weights attached to product names like "atta 10kg" or "butter 500g"
      const nextWord = words[i + 1] || '';
      const looksLikePackSize =
        isNum && /^\d+$/.test(w) && Number(w) >= 50 && /^(g|gm|gram|ml)$/i.test(nextWord);

      if (isNum && seenNonNumber && !looksLikePackSize && current.length >= 2) {
        segments.push(current.join(' '));
        current = [w];
        seenNonNumber = false;
      } else {
        current.push(w);
        if (!isNum && !STOP_WORDS.has(w)) {
          seenNonNumber = true;
        }
      }
    }
    if (current.length > 0) segments.push(current.join(' '));
  }

  const matchedMap = new Map<string, ParsedVoiceLine>();
  const unmatched: string[] = [];
  const unmatchedDetails: UnmatchedVoiceLine[] = [];

  for (const seg of segments) {
    const words = seg.split(/\s+/).filter(Boolean);
    let quantity = 1;
    const itemWords: string[] = [];

    for (let i = 0; i < words.length; i++) {
      const num = parseNumberToken(words[i]);
      if (num !== null && itemWords.length === 0) {
        quantity = num;
      } else {
        itemWords.push(words[i]);
      }
    }

    const queryTokens = expandTokens(itemWords);
    if (queryTokens.length === 0) continue;

    let bestProduct: Product | null = null;
    let bestScore = 0;
    for (const prod of products) {
      const score = scoreProductMatch(queryTokens, prod);
      if (score > bestScore) {
        bestScore = score;
        bestProduct = prod;
      }
    }

    if (bestProduct && bestScore >= 0.45) {
      const existing = matchedMap.get(bestProduct._id);
      if (existing) {
        existing.quantity = Math.round((existing.quantity + quantity) * 100) / 100;
      } else {
        matchedMap.set(bestProduct._id, {
          product: bestProduct,
          quantity,
          matchedText: seg,
          confidence: Math.min(1, Math.round(bestScore * 100) / 100)
        });
      }
    } else {
      unmatched.push(seg);
      const cleanNameWords = itemWords.filter((w) => !STOP_WORDS.has(w));
      const suggestedName = cleanNameWords
        .map((w) => (w[0] ? w[0].toUpperCase() + w.slice(1) : w))
        .join(' ')
        .trim();
      unmatchedDetails.push({
        rawText: seg,
        suggestedName: suggestedName || seg,
        suggestedQuantity: quantity
      });
    }
  }

  return {
    items: Array.from(matchedMap.values()),
    unmatched,
    unmatchedDetails,
    detectedCustomer,
    detectedPaymentMode
  };
}

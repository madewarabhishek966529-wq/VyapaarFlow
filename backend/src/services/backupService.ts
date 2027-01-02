import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { ENV } from '../config/env';
import {
  Customer,
  Expense,
  GallaClosing,
  Product,
  Sale,
  Store,
  Supplier,
  isValidObjectId
} from '../models';
import { logger } from './logger';

export const BACKUP_CSV_ENTITIES = [
  'summary',
  'products',
  'sales',
  'customers_udhaar',
  'suppliers',
  'expenses',
  'nightly_galla'
] as const;

export type BackupCsvEntity = (typeof BACKUP_CSV_ENTITIES)[number];

export interface BackupCounts {
  products: number;
  sales: number;
  customers: number;
  suppliers: number;
  expenses: number;
  gallaClosings: number;
}

export interface BackupMetadata {
  storeId: string;
  shopName: string;
  lastBackupAt: string;
  reason: string;
  backupDir: string;
  xlsxPath: string;
  csvDir: string;
  counts: BackupCounts;
  snapshots: { name: string; createdAt: string; sizeBytes: number }[];
}

type CellValue = string | number | boolean | null | undefined;

interface SheetInput {
  name: string;
  headers: string[];
  rows: CellValue[][];
}

const MAX_ROLLING_SNAPSHOTS = 30;
const SNAPSHOT_MIN_INTERVAL_MS = 10 * 60 * 1000;
const DEBOUNCE_MS = 1200;

const pendingTimers = new Map<string, NodeJS.Timeout>();
const runningBackups = new Map<string, Promise<BackupMetadata>>();
const lastSnapshotAt = new Map<string, number>();

// Neutralize CSV / Excel formula injection (DDE / = / + / - / @)
export function sanitizeSpreadsheetText(raw: string): string {
  const cleaned = raw.replace(/\u0000/g, '');
  if (/^[=+\-@\t\r]/.test(cleaned)) {
    return `'${cleaned}`;
  }
  return cleaned;
}

export function formatCsvCell(val: CellValue): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  const safe = sanitizeSpreadsheetText(String(val));
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function buildCsvBuffer(headers: string[], rows: CellValue[][]): Buffer {
  const lines = [
    headers.map(formatCsvCell).join(','),
    ...rows.map((row) => row.map(formatCsvCell).join(','))
  ];
  // UTF-8 BOM ensures Microsoft Excel displays Marathi/Hindi Devanagari cleanly
  return Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8');
}

// ============================================================================
// Pure-Node RFC-1950/ZIP + OOXML (.xlsx) Builder (Zero external deps / CVEs)
// ============================================================================
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function createZipBuffer(entries: { name: string; data: Buffer }[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8');
    const raw = entry.data;
    const compressed = zlib.deflateRawSync(raw, { level: 6 });
    const checksum = crc32(raw);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // local file header sig
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // central dir sig
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function escapeXml(str: string): string {
  return str
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(idx: number): string {
  let n = idx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function buildWorksheetXml(sheet: SheetInput): string {
  const widths = sheet.headers.map((h) => Math.max(12, Math.min(40, h.length + 4)));
  const allRows: { values: CellValue[]; isHeader: boolean }[] = [
    { values: sheet.headers, isHeader: true },
    ...sheet.rows.map((values) => ({ values, isHeader: false }))
  ];

  const rowXml: string[] = [];
  allRows.forEach((row, rIdx) => {
    const rowNum = rIdx + 1;
    const cellsXml: string[] = [];
    row.values.forEach((val, cIdx) => {
      const ref = `${colLetter(cIdx)}${rowNum}`;
      const styleAttr = row.isHeader ? ' s="1"' : '';
      if (val === null || val === undefined || val === '') {
        return;
      }
      if (!row.isHeader && typeof val === 'number' && Number.isFinite(val)) {
        const len = String(val).length + 3;
        if (len > widths[cIdx]) widths[cIdx] = Math.min(40, len);
        cellsXml.push(`<c r="${ref}"${styleAttr}><v>${val}</v></c>`);
      } else {
        const rawText = typeof val === 'boolean' ? (val ? 'Yes' : 'No') : String(val);
        const safeText = row.isHeader ? rawText : sanitizeSpreadsheetText(rawText);
        const len = safeText.length + 3;
        if (len > widths[cIdx]) widths[cIdx] = Math.min(42, len);
        cellsXml.push(
          `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${escapeXml(
            safeText
          )}</t></is></c>`
        );
      }
    });
    rowXml.push(`<row r="${rowNum}">${cellsXml.join('')}</row>`);
  });

  const colsXml = widths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('');

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<cols>${colsXml}</cols>` +
    `<sheetData>${rowXml.join('')}</sheetData>` +
    `</worksheet>`
  );
}

export function buildXlsxBuffer(sheets: SheetInput[]): Buffer {
  const safeSheets = sheets.map((s, idx) => ({
    ...s,
    name: s.name.replace(/[:\\/?*[\]]/g, '').slice(0, 31) || `Sheet${idx + 1}`
  }));

  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    safeSheets
      .map(
        (_, i) =>
          `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
      )
      .join('') +
    `</Types>`;

  const rootRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>` +
    safeSheets
      .map(
        (s, i) =>
          `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
      )
      .join('') +
    `</sheets></workbook>`;

  const workbookRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    safeSheets
      .map(
        (_, i) =>
          `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
      )
      .join('') +
    `<Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  // Minimal clean styles: style 0 = default body, style 1 = bold white on Warm Ochre (#B45309) header
  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="2">` +
    `<font><sz val="11"/><name val="Calibri"/></font>` +
    `<font><b/><sz val="11"/><color rgb="FFFDFBF7"/><name val="Calibri"/></font>` +
    `</fonts>` +
    `<fills count="3">` +
    `<fill><patternFill patternType="none"/></fill>` +
    `<fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFB45309"/><bgColor indexed="64"/></patternFill></fill>` +
    `</fills>` +
    `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="2">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>` +
    `</cellXfs>` +
    `</styleSheet>`;

  const entries: { name: string; data: Buffer }[] = [
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(rootRels, 'utf8') },
    { name: 'xl/workbook.xml', data: Buffer.from(workbookXml, 'utf8') },
    { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from(workbookRels, 'utf8') },
    { name: 'xl/styles.xml', data: Buffer.from(stylesXml, 'utf8') }
  ];

  safeSheets.forEach((sheet, idx) => {
    entries.push({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      data: Buffer.from(buildWorksheetXml(sheet), 'utf8')
    });
  });

  return createZipBuffer(entries);
}

// ============================================================================
// Store Backup Paths, Atomic Writes & Rolling Snapshots
// ============================================================================
function atomicWriteFile(filePath: string, data: Buffer): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, data);
  fs.renameSync(tmpPath, filePath);
}

export function getStoreBackupDirs(storeId: string) {
  if (!isValidObjectId(storeId)) {
    throw new Error('Invalid storeId for backup');
  }
  const base = path.resolve(ENV.backupDir, storeId);
  return {
    base,
    latestDir: path.join(base, 'latest'),
    csvDir: path.join(base, 'latest', 'csv'),
    snapshotsDir: path.join(base, 'snapshots'),
    xlsxPath: path.join(base, 'latest', 'VyapaarFlow-Master-Backup.xlsx'),
    metaPath: path.join(base, 'latest', 'backup-meta.json')
  };
}

function listSnapshots(snapshotsDir: string): { name: string; createdAt: string; sizeBytes: number }[] {
  if (!fs.existsSync(snapshotsDir)) return [];
  return fs
    .readdirSync(snapshotsDir)
    .filter((f) => f.endsWith('.xlsx'))
    .map((name) => {
      const stat = fs.statSync(path.join(snapshotsDir, name));
      return {
        name,
        createdAt: stat.mtime.toISOString(),
        sizeBytes: stat.size
      };
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

function pruneSnapshots(snapshotsDir: string): void {
  const snaps = listSnapshots(snapshotsDir);
  for (const old of snaps.slice(MAX_ROLLING_SNAPSHOTS)) {
    fs.rmSync(path.join(snapshotsDir, old.name), { force: true });
  }
}

export async function runStoreBackup(
  storeId: string,
  reason = 'auto',
  forceSnapshot = false
): Promise<BackupMetadata> {
  const inflight = runningBackups.get(storeId);
  if (inflight && !forceSnapshot) return inflight;

  const task = (async () => {
    const dirs = getStoreBackupDirs(storeId);
    const [store, products, sales, customers, suppliers, expenses, gallaClosings] =
      await Promise.all([
        Store.findById(storeId).lean(),
        Product.find({ storeId }).sort({ name: 1 }).lean(),
        Sale.find({ storeId }).sort({ createdAt: -1 }).limit(10000).lean(),
        Customer.find({ storeId }).sort({ udhaarBalance: -1, name: 1 }).lean(),
        Supplier.find({ storeId }).sort({ payableBalance: -1, name: 1 }).lean(),
        Expense.find({ storeId }).sort({ date: -1 }).limit(5000).lean(),
        GallaClosing.find({ storeId }).sort({ createdAt: -1 }).limit(1000).lean()
      ]);

    const now = new Date();
    const nowIso = now.toISOString();
    const completedSales = sales.filter((s) => s.status === 'COMPLETED');
    const totalRevenue =
      Math.round(completedSales.reduce((acc, s) => acc + (s.grandTotal || 0), 0) * 100) / 100;
    const totalUdhaar =
      Math.round(customers.reduce((acc, c) => acc + (c.udhaarBalance || 0), 0) * 100) / 100;
    const totalPayable =
      Math.round(suppliers.reduce((acc, s) => acc + (s.payableBalance || 0), 0) * 100) / 100;
    const totalExpenses =
      Math.round(expenses.reduce((acc, e) => acc + (e.amount || 0), 0) * 100) / 100;

    const summarySheet: SheetInput = {
      name: 'Summary',
      headers: ['Metric', 'Value'],
      rows: [
        ['Shop Name', store?.name || 'VyapaarFlow Store'],
        ['Owner Name', store?.ownerName || ''],
        ['Mobile', store?.mobile || ''],
        ['City / State', `${store?.city || ''}${store?.state ? `, ${store.state}` : ''}`],
        ['GSTIN', store?.gstin || ''],
        ['UPI ID', store?.upiId || ''],
        ['Backup Generated At', nowIso],
        ['Trigger', reason],
        ['Total Catalog Products', products.length],
        ['Total Completed Sales Bills', completedSales.length],
        ['Total Sales Revenue (INR)', totalRevenue],
        ['Total Pending Udhaar Receivable (INR)', totalUdhaar],
        ['Total Supplier Payable (INR)', totalPayable],
        ['Total Operating Expenses (INR)', totalExpenses],
        ['Nightly Galla Records', gallaClosings.length]
      ]
    };

    const productsSheet: SheetInput = {
      name: 'Products',
      headers: [
        'SKU',
        'Barcode',
        'Product Name',
        'Category',
        'Unit',
        'Cost Price',
        'Selling Price',
        'MRP',
        'GST %',
        'Stock',
        'Min Stock',
        'Supplier',
        'Active'
      ],
      rows: products.map((p) => [
        p.sku,
        p.barcode || '',
        p.name,
        p.category,
        p.unit,
        p.costPrice,
        p.sellingPrice,
        p.mrp,
        p.gstRate,
        p.stock,
        p.minStock,
        p.supplierName || '',
        p.isActive
      ])
    };

    const salesSheet: SheetInput = {
      name: 'Sales_Bills',
      headers: [
        'Invoice No',
        'Date',
        'Customer',
        'Mobile',
        'Items Count',
        'Subtotal',
        'Discount',
        'GST',
        'Grand Total',
        'Payment Mode',
        'Paid Amount',
        'Udhaar Added',
        'COGS',
        'Status'
      ],
      rows: sales.map((s) => [
        s.invoiceNumber,
        new Date(s.createdAt).toISOString().slice(0, 19).replace('T', ' '),
        s.customerName,
        s.customerMobile || '',
        s.items?.length || 0,
        s.subtotal,
        s.billDiscountAmount || 0,
        s.gstTotal,
        s.grandTotal,
        s.paymentMode,
        s.paidAmount,
        s.udhaarAmount,
        s.cogsTotal,
        s.status
      ])
    };

    const customersSheet: SheetInput = {
      name: 'Customers_Udhaar',
      headers: [
        'Customer Name',
        'Mobile',
        'Address',
        'Pending Udhaar (INR)',
        'Credit Limit (INR)',
        'Total Purchased (INR)',
        'Notes'
      ],
      rows: customers.map((c) => [
        c.name,
        c.mobile,
        c.address || '',
        c.udhaarBalance,
        c.creditLimit,
        c.totalPurchased,
        c.notes || ''
      ])
    };

    const suppliersSheet: SheetInput = {
      name: 'Suppliers',
      headers: [
        'Supplier Name',
        'Contact Person',
        'Mobile',
        'GSTIN',
        'Address',
        'Total Purchased (INR)',
        'Total Paid (INR)',
        'Payable Balance (INR)'
      ],
      rows: suppliers.map((s) => [
        s.name,
        s.contactPerson || '',
        s.mobile,
        s.gstin || '',
        s.address || '',
        s.totalPurchased,
        s.totalPaid,
        s.payableBalance
      ])
    };

    const expensesSheet: SheetInput = {
      name: 'Expenses',
      headers: ['Date', 'Category', 'Title', 'Amount (INR)', 'Payment Mode', 'Note'],
      rows: expenses.map((e) => [
        new Date(e.date).toISOString().slice(0, 10),
        e.category,
        e.title,
        e.amount,
        e.paymentMode,
        e.note || ''
      ])
    };

    const gallaSheet: SheetInput = {
      name: 'Nightly_Galla',
      headers: [
        'Date',
        'Opening Cash',
        'Cash Sales',
        'Udhaar Cash In',
        'Cash Expenses',
        'Supplier Cash Out',
        'Expected Cash',
        'Counted Cash',
        'Difference',
        'Note'
      ],
      rows: gallaClosings.map((g) => [
        g.date,
        g.openingCash,
        g.cashSales,
        g.udhaarCashIn,
        g.cashExpenses,
        g.supplierCashOut,
        g.expectedCash,
        g.countedCash,
        g.difference,
        g.note || ''
      ])
    };

    const entitySheets: Record<BackupCsvEntity, SheetInput> = {
      summary: summarySheet,
      products: productsSheet,
      sales: salesSheet,
      customers_udhaar: customersSheet,
      suppliers: suppliersSheet,
      expenses: expensesSheet,
      nightly_galla: gallaSheet
    };

    const xlsxBuffer = buildXlsxBuffer(Object.values(entitySheets));
    atomicWriteFile(dirs.xlsxPath, xlsxBuffer);

    for (const [entity, sheet] of Object.entries(entitySheets)) {
      atomicWriteFile(
        path.join(dirs.csvDir, `${entity}.csv`),
        buildCsvBuffer(sheet.headers, sheet.rows)
      );
    }

    // Write rolling timestamped snapshot if manual or >= 10 minutes since previous snapshot
    const prevSnap = lastSnapshotAt.get(storeId) || 0;
    const existingSnaps = listSnapshots(dirs.snapshotsDir);
    if (forceSnapshot || existingSnaps.length === 0 || Date.now() - prevSnap >= SNAPSHOT_MIN_INTERVAL_MS) {
      const stamp = nowIso.replace(/[:.]/g, '-').slice(0, 19);
      const snapPath = path.join(dirs.snapshotsDir, `VyapaarFlow-Backup-${stamp}.xlsx`);
      atomicWriteFile(snapPath, xlsxBuffer);
      lastSnapshotAt.set(storeId, Date.now());
      pruneSnapshots(dirs.snapshotsDir);
    }

    const meta: BackupMetadata = {
      storeId,
      shopName: store?.name || 'VyapaarFlow Store',
      lastBackupAt: nowIso,
      reason,
      backupDir: dirs.base,
      xlsxPath: dirs.xlsxPath,
      csvDir: dirs.csvDir,
      counts: {
        products: products.length,
        sales: sales.length,
        customers: customers.length,
        suppliers: suppliers.length,
        expenses: expenses.length,
        gallaClosings: gallaClosings.length
      },
      snapshots: listSnapshots(dirs.snapshotsDir)
    };

    atomicWriteFile(dirs.metaPath, Buffer.from(JSON.stringify(meta, null, 2), 'utf8'));
    return meta;
  })().finally(() => {
    runningBackups.delete(storeId);
  });

  runningBackups.set(storeId, task);
  return task;
}

export function scheduleAutoBackup(storeId: string, reason: string): void {
  if (!isValidObjectId(storeId)) return;
  const existing = pendingTimers.get(storeId);
  if (existing) clearTimeout(existing);

  const timer = setTimeout(() => {
    pendingTimers.delete(storeId);
    runStoreBackup(storeId, reason, false).catch((err) => {
      logger.warn('Automatic store backup failed', {
        storeId,
        reason,
        error: err instanceof Error ? err.message : String(err)
      });
    });
  }, DEBOUNCE_MS);
  timer.unref();
  pendingTimers.set(storeId, timer);
}

export async function getBackupStatus(storeId: string): Promise<BackupMetadata> {
  const dirs = getStoreBackupDirs(storeId);
  if (fs.existsSync(dirs.metaPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(dirs.metaPath, 'utf8')) as BackupMetadata;
      parsed.snapshots = listSnapshots(dirs.snapshotsDir);
      return parsed;
    } catch {
      // Regenerate below if metadata file was corrupted
    }
  }
  return runStoreBackup(storeId, 'initial-sync', false);
}

export function getLanApiUrls(port: number): string[] {
  const urls: string[] = [];
  const nets = os.networkInterfaces();
  for (const iface of Object.values(nets)) {
    for (const net of iface || []) {
      if (net.family === 'IPv4' && !net.internal) {
        urls.push(`http://${net.address}:${port}/api`);
      }
    }
  }
  return urls;
}

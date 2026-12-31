import React, { useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Printer, Download, ReceiptText, FileText, QrCode } from 'lucide-react';
import type { Sale, StoreProfile } from '@vyapaarflow/shared';
import { Modal } from './Modal';
import { useLanguage } from '../i18n/LanguageContext';
import { formatDateTime, formatINR } from '../lib/format';

interface ReceiptModalProps {
  open: boolean;
  onClose: () => void;
  sale: Sale | null;
  store: StoreProfile | null;
  receiptText: string;
  upiLink: string;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  open,
  onClose,
  sale,
  store,
  receiptText,
  upiLink
}) => {
  const { t } = useLanguage();
  const [tab, setTab] = useState<'thermal' | 'invoice' | 'upi'>('thermal');
  const [exporting, setExporting] = useState(false);
  const invoiceRef = useRef<HTMLDivElement>(null);

  if (!sale) return null;

  // Dynamic import keeps ~695 KB of html2canvas + jsPDF out of initial page loads
  const handleDownloadPdf = async () => {
    if (!invoiceRef.current) return;
    setExporting(true);
    try {
      const [{ default: html2canvas }, { default: jsPDF }] = await Promise.all([
        import('html2canvas'),
        import('jspdf')
      ]);
      const canvas = await html2canvas(invoiceRef.current, { scale: 2, backgroundColor: '#ffffff' });
      const imgData = canvas.toDataURL('image/png');
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const imgHeight = (canvas.height * pageWidth) / canvas.width;
      pdf.addImage(imgData, 'PNG', 0, 0, pageWidth, imgHeight);
      pdf.save(`${sale.invoiceNumber}.pdf`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${sale.invoiceNumber} — ${sale.customerName}`}
      subtitle={formatDateTime(sale.createdAt)}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap p-1 rounded-lg bg-khata-raised border border-khata-rule">
            <button
              type="button"
              onClick={() => setTab('thermal')}
              className={`h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                tab === 'thermal' ? 'bg-khata-card text-ink-primary shadow-khata' : 'text-ink-secondary'
              }`}
            >
              <ReceiptText className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>{t('bill.receiptTab')}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('invoice')}
              className={`h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                tab === 'invoice' ? 'bg-khata-card text-ink-primary shadow-khata' : 'text-ink-secondary'
              }`}
            >
              <FileText className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>{t('bill.invoiceTab')}</span>
            </button>
            {upiLink && (
              <button
                type="button"
                onClick={() => setTab('upi')}
                className={`h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  tab === 'upi' ? 'bg-khata-card text-ink-primary shadow-khata' : 'text-ink-secondary'
                }`}
              >
                <QrCode className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>{t('bill.upiTab')}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {tab === 'invoice' && (
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={exporting}
                className="btn-secondary h-9 px-3 text-xs"
              >
                <Download className="w-4 h-4" strokeWidth={1.5} />
                <span>{exporting ? 'Preparing...' : t('common.downloadPdf')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="btn-primary h-9 px-3 text-xs"
            >
              <Printer className="w-4 h-4" strokeWidth={1.5} />
              <span>{t('common.print')}</span>
            </button>
          </div>
        </div>

        {tab === 'thermal' && (
          <div className="print-area mx-auto max-w-[330px] bg-white border border-khata-rule-strong rounded-xl p-5 shadow-khata">
            <pre className="font-mono text-[12px] leading-relaxed text-ink-primary whitespace-pre-wrap">
              {receiptText}
            </pre>
            {upiLink && (
              <div className="mt-4 pt-3 border-t border-dashed border-khata-rule-strong flex flex-col items-center gap-1.5">
                <QRCodeSVG value={upiLink} size={116} bgColor="#ffffff" fgColor="#1F1B16" />
                <span className="font-mono text-[11px] text-ink-secondary">
                  Scan to pay {formatINR(sale.grandTotal)}
                </span>
              </div>
            )}
          </div>
        )}

        {tab === 'invoice' && (
          <div
            ref={invoiceRef}
            className="print-area bg-white border border-khata-rule-strong rounded-xl p-4 sm:p-8 text-ink-primary space-y-5"
          >
            <div className="flex flex-wrap justify-between gap-4 pb-4 border-b border-khata-rule-strong">
              <div>
                <h3 className="text-lg font-semibold">{store?.name || 'VyapaarFlow Store'}</h3>
                <p className="text-xs text-ink-secondary mt-1">
                  {[store?.address, store?.city, store?.state, store?.pincode]
                    .filter(Boolean)
                    .join(', ')}
                </p>
                {store?.mobile && <p className="text-xs text-ink-secondary">Phone: {store.mobile}</p>}
                {store?.gstin && (
                  <p className="text-xs font-mono text-ink-primary mt-1">GSTIN: {store.gstin}</p>
                )}
              </div>
              <div className="text-right">
                <div className="text-sm font-medium text-ochre-dark">Tax Invoice</div>
                <div className="font-mono text-base font-medium mt-1">{sale.invoiceNumber}</div>
                <div className="text-xs text-ink-secondary mt-0.5">{formatDateTime(sale.createdAt)}</div>
              </div>
            </div>

            <div className="flex flex-wrap justify-between gap-4 text-xs">
              <div>
                <div className="text-ink-muted">Billed to</div>
                <div className="text-sm font-medium mt-0.5">{sale.customerName}</div>
                {sale.customerMobile && <div className="text-ink-secondary">{sale.customerMobile}</div>}
              </div>
              <div className="text-right">
                <div className="text-ink-muted">Payment</div>
                <div className="text-sm font-medium mt-0.5">{sale.paymentMode}</div>
                {sale.udhaarAmount > 0 && (
                  <div className="text-vermilion font-mono">
                    Udhaar added: {formatINR(sale.udhaarAmount, 2)}
                  </div>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[460px] text-xs border-collapse">
                <thead>
                  <tr className="border-y border-khata-rule-strong bg-khata-bg/60 text-ink-secondary">
                    <th className="py-2 px-2 text-left font-medium">#</th>
                    <th className="py-2 px-2 text-left font-medium">Item</th>
                    <th className="py-2 px-2 text-right font-medium">Qty</th>
                    <th className="py-2 px-2 text-right font-medium">Rate</th>
                    <th className="py-2 px-2 text-right font-medium">GST</th>
                    <th className="py-2 px-2 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-khata-rule">
                  {sale.items.map((item, idx) => (
                    <tr key={`${item.productId}-${idx}`}>
                      <td className="py-2 px-2 font-mono text-ink-muted">{idx + 1}</td>
                      <td className="py-2 px-2">
                        <div className="font-medium">{item.productName}</div>
                        <div className="text-[11px] font-mono text-ink-muted">{item.sku}</div>
                      </td>
                      <td className="py-2 px-2 text-right font-mono">
                        {item.quantity} {item.unit}
                      </td>
                      <td className="py-2 px-2 text-right font-mono">{formatINR(item.unitPrice, 2)}</td>
                      <td className="py-2 px-2 text-right font-mono">
                        {item.gstRate}% ({formatINR(item.gstAmount, 2)})
                      </td>
                      <td className="py-2 px-2 text-right font-mono font-medium">
                        {formatINR(item.lineTotal, 2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap justify-between items-end gap-6 pt-3 border-t border-khata-rule-strong">
              <div className="text-xs text-ink-secondary max-w-xs">
                {store?.upiId && <div className="font-mono text-ink-primary">UPI: {store.upiId}</div>}
                {store?.footerNote && <p className="mt-1">{store.footerNote}</p>}
              </div>
              <div className="w-60 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-ink-secondary">Subtotal</span>
                  <span className="num">{formatINR(sale.subtotal, 2)}</span>
                </div>
                {sale.billDiscountAmount > 0 && (
                  <div className="flex justify-between text-forest">
                    <span>Discount ({sale.billDiscountPercent}%)</span>
                    <span className="num">-{formatINR(sale.billDiscountAmount, 2)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-ink-secondary">CGST + SGST (included)</span>
                  <span className="num">{formatINR(sale.gstTotal, 2)}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-khata-rule-strong text-sm font-semibold">
                  <span>Grand total</span>
                  <span className="num">{formatINR(sale.grandTotal, 2)}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'upi' && upiLink && (
          <div className="flex flex-col items-center py-6 gap-4 bg-white rounded-xl border border-khata-rule">
            <QRCodeSVG value={upiLink} size={210} bgColor="#ffffff" fgColor="#1F1B16" />
            <div className="text-center">
              <div className="text-xl font-mono font-semibold text-ink-primary">
                {formatINR(sale.grandTotal)}
              </div>
              <div className="text-xs text-ink-secondary mt-1">
                {store?.upiName || store?.name} · <span className="font-mono">{store?.upiId}</span>
              </div>
              <div className="text-xs text-ink-muted mt-1">
                Works with Google Pay, PhonePe, Paytm, and BHIM UPI
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};

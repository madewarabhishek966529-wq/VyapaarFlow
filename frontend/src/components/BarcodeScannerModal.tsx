import React, { useEffect, useRef, useState } from 'react';
import { Camera, Search } from 'lucide-react';
import { Modal } from './Modal';
import { useLanguage } from '../i18n/LanguageContext';

interface BarcodeScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
  title?: string;
  subtitle?: string;
  quickSamples?: { name: string; barcode: string; tag?: string }[];
}

export const INDIAN_AUTOFILL_SAMPLES: { name: string; barcode: string; tag: string }[] = [
  { name: 'Britannia Good Day 200g', barcode: '8901063162211', tag: 'New 890' },
  { name: 'Dettol Original Soap 125g', barcode: '8901396315001', tag: 'New 890' },
  { name: 'Brooke Bond Red Label 500g', barcode: '8901030704222', tag: 'New 890' },
  { name: 'Amul Taaza Milk 1L', barcode: '8901262150118', tag: 'New 890' }
];

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  open,
  onClose,
  onDetected,
  title,
  subtitle,
  quickSamples = []
}) => {
  const { t } = useLanguage();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [manualCode, setManualCode] = useState('');
  const [cameraError, setCameraError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    let controls: { stop: () => void } | null = null;
    setCameraError(null);

    const handleResult = (result: any) => {
      if (result && active) {
        const code = result.getText();
        controls?.stop();
        onDetected(code);
        onClose();
      }
    };

    // Dynamic import keeps ~443 KB of @zxing out of initial page loads until camera opens
    const start = async () => {
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser');
        if (!active || !videoRef.current) return;
        const reader = new BrowserMultiFormatReader();
        try {
          controls = await reader.decodeFromConstraints(
            { video: { facingMode: { ideal: 'environment' } } },
            videoRef.current,
            handleResult
          );
        } catch {
          controls = await reader.decodeFromVideoDevice(
            undefined,
            videoRef.current,
            handleResult
          );
        }
      } catch {
        if (active) {
          setCameraError(t('scan.cameraFallback'));
        }
      }
    };

    start();

    return () => {
      active = false;
      controls?.stop();
    };
  }, [open, onDetected, onClose, t]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    onDetected(manualCode.trim());
    setManualCode('');
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title || t('scan.title')}
      subtitle={subtitle || t('scan.subtitle')}
      maxWidth="max-w-md"
    >
      <div className="space-y-4">
        <div className="relative rounded-xl overflow-hidden bg-ink-primary aspect-[16/10] flex items-center justify-center">
          <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
          {cameraError ? (
            <div className="absolute inset-0 bg-khata-raised flex flex-col items-center justify-center p-5 text-center gap-2">
              <Camera className="w-6 h-6 text-ink-muted" strokeWidth={1.5} />
              <p className="text-xs text-ink-secondary">{cameraError}</p>
            </div>
          ) : (
            <div className="pointer-events-none absolute inset-6 border-2 border-ochre/85 rounded-lg" />
          )}
        </div>

        <form onSubmit={handleManualSubmit} className="flex gap-2">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2"
              strokeWidth={1.5}
            />
            <input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="8901063162211 (EAN-13 / QR)"
              className="khata-input pl-9 font-mono"
            />
          </div>
          <button type="submit" className="btn-primary">
            {t('scan.lookup')}
          </button>
        </form>

        {quickSamples.length > 0 && (
          <div className="pt-2 border-t border-khata-rule">
            <div className="text-xs text-ink-muted mb-2">{t('scan.quickTest')}</div>
            <div className="grid grid-cols-1 gap-1.5">
              {quickSamples.slice(0, 5).map((sample) => (
                <button
                  key={sample.barcode}
                  type="button"
                  onClick={() => {
                    onDetected(sample.barcode);
                    onClose();
                  }}
                  className="h-9 px-3 rounded-lg bg-khata-raised hover:bg-khata-hover flex items-center justify-between gap-2 text-xs text-left transition-colors"
                >
                  <span className="text-ink-primary truncate">{sample.name}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {sample.tag && (
                      <span className="px-1.5 py-0.5 rounded bg-ochre-soft text-ochre-dark text-[10px] font-medium">
                        {sample.tag}
                      </span>
                    )}
                    <span className="font-mono text-ink-muted">{sample.barcode}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};

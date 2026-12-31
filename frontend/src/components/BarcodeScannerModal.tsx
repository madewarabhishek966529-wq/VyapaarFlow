import React, { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { Camera, Search } from 'lucide-react';
import { Modal } from './Modal';
import { useLanguage } from '../i18n/LanguageContext';

interface BarcodeScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
  quickSamples?: { name: string; barcode: string }[];
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  open,
  onClose,
  onDetected,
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

    const start = async () => {
      try {
        const reader = new BrowserMultiFormatReader();
        if (!videoRef.current) return;
        controls = await reader.decodeFromVideoDevice(
          undefined,
          videoRef.current,
          (result) => {
            if (result && active) {
              const code = result.getText();
              controls?.stop();
              onDetected(code);
              onClose();
            }
          }
        );
      } catch {
        if (active) {
          setCameraError('Camera unavailable on this device. Enter a barcode or tap a quick item below.');
        }
      }
    };

    start();

    return () => {
      active = false;
      controls?.stop();
    };
  }, [open, onDetected, onClose]);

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
      title={t('bill.scanBarcode')}
      subtitle="Point camera at product barcode or type SKU / EAN code"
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
            <div className="pointer-events-none absolute inset-6 border-2 border-ochre/80 rounded-lg" />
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
              placeholder="8901725111011 or ATT-10K"
              className="khata-input pl-9 font-mono"
            />
          </div>
          <button type="submit" className="btn-primary">
            {t('common.add')}
          </button>
        </form>

        {quickSamples.length > 0 && (
          <div className="pt-2 border-t border-khata-rule">
            <div className="text-xs text-ink-muted mb-2">Quick counter barcodes</div>
            <div className="grid grid-cols-1 gap-1.5">
              {quickSamples.slice(0, 4).map((sample) => (
                <button
                  key={sample.barcode}
                  type="button"
                  onClick={() => {
                    onDetected(sample.barcode);
                    onClose();
                  }}
                  className="h-9 px-3 rounded-lg bg-khata-raised hover:bg-khata-hover flex items-center justify-between text-xs text-left transition-colors"
                >
                  <span className="text-ink-primary truncate pr-2">{sample.name}</span>
                  <span className="font-mono text-ink-muted shrink-0">{sample.barcode}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};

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
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  open,
  onClose,
  onDetected,
  title,
  subtitle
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

    // Dynamic import keeps @zxing out of initial page loads until camera opens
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
              placeholder="Enter barcode, SKU, or QR text"
              className="khata-input pl-9 font-mono"
            />
          </div>
          <button type="submit" className="btn-primary">
            {t('scan.lookup')}
          </button>
        </form>
      </div>
    </Modal>
  );
};

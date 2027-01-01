import React, { createContext, useContext, useEffect, useState } from 'react';
import type { VoiceBillParseResult } from '@vyapaarflow/shared';

export type DeviceMode = 'auto' | 'pc' | 'phone';

interface DeviceContextType {
  mode: DeviceMode;
  setMode: (mode: DeviceMode) => void;
  isPhoneUI: boolean;
  isSimulatedPhone: boolean;
  isRealDesktopViewport: boolean;
  voiceModalOpen: boolean;
  openVoiceModal: () => void;
  closeVoiceModal: () => void;
  pendingVoiceResult: VoiceBillParseResult | null;
  submitVoiceResult: (result: VoiceBillParseResult) => void;
  clearPendingVoiceResult: () => void;
}

const DeviceContext = createContext<DeviceContextType | undefined>(undefined);

export const DeviceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const [mode, setModeState] = useState<DeviceMode>(() => {
    const saved = localStorage.getItem('vf_device_mode');
    if (saved === 'pc' || saved === 'phone' || saved === 'auto') return saved;
    return 'auto';
  });
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [pendingVoiceResult, setPendingVoiceResult] = useState<VoiceBillParseResult | null>(null);

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const setMode = (next: DeviceMode) => {
    setModeState(next);
    localStorage.setItem('vf_device_mode', next);
  };

  const isNativeMobile = Boolean(
    typeof window !== 'undefined' && (window as any).Capacitor?.isNativePlatform?.()
  );
  const isRealDesktopViewport = !isNativeMobile && viewportWidth >= 768;
  const isPhoneUI =
    mode === 'phone' || (mode === 'auto' && (isNativeMobile || viewportWidth < 768));
  const isSimulatedPhone = mode === 'phone' && isRealDesktopViewport;

  return (
    <DeviceContext.Provider
      value={{
        mode,
        setMode,
        isPhoneUI,
        isSimulatedPhone,
        isRealDesktopViewport,
        voiceModalOpen,
        openVoiceModal: () => setVoiceModalOpen(true),
        closeVoiceModal: () => setVoiceModalOpen(false),
        pendingVoiceResult,
        submitVoiceResult: (result) => setPendingVoiceResult(result),
        clearPendingVoiceResult: () => setPendingVoiceResult(null)
      }}
    >
      {children}
    </DeviceContext.Provider>
  );
};

export function useDevice() {
  const ctx = useContext(DeviceContext);
  if (!ctx) throw new Error('useDevice must be used within DeviceProvider');
  return ctx;
}

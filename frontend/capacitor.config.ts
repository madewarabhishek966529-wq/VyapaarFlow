import type { CapacitorConfig } from '@capacitor/cli';

const liveServerUrl = process.env.CAPACITOR_SERVER_URL?.trim();

const config: CapacitorConfig = {
  appId: 'in.vyapaarflow.app',
  appName: 'VyapaarFlow',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: true,
    ...(liveServerUrl ? { url: liveServerUrl } : {})
  },
  android: {
    allowMixedContent: true
  }
};

export default config;

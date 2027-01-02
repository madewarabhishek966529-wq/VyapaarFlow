import type { CapacitorConfig } from '@capacitor/cli';

const liveServerUrl = process.env.CAPACITOR_SERVER_URL?.trim();

const config: CapacitorConfig = {
  appId: 'in.vyapaarflow.app',
  appName: 'VyapaarFlow',
  webDir: 'dist',
  server: {
    // http://localhost is treated as a Secure Context (camera/mic work) while allowing LAN HTTP shop servers without Mixed-Content blocks
    androidScheme: 'http',
    cleartext: true,
    ...(liveServerUrl ? { url: liveServerUrl } : {})
  },
  android: {
    allowMixedContent: true
  }
};

export default config;

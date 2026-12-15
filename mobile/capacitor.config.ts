import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.daymind.app',
  appName: 'DayMind',
  webDir: 'web',
  android: {
    allowMixedContent: true,
  },
};

export default config;
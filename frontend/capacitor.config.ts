import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.gathermates.app',
  appName: 'GatherMates',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
}

export default config

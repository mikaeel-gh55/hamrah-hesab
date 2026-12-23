// Capacitor Android packaging configuration for Hamrah Hesab.
// Run `npm install @capacitor/cli @capacitor/android && npx cap add android`
// in an environment with Android SDK / Android Studio to generate the APK.
const config = {
  appId: 'com.hamrahhesab.app',
  appName: 'همراه حساب',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#FAF9FD',
  },
};

export default config;

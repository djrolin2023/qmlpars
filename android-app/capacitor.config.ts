import { CapacitorConfig } from '@capacitor/cli';
const config: CapacitorConfig = {
  appId: "cn.qmlpars.com",
  appName: "乾明车牌识别",
  webDir: 'www',
  android: { appendUserAgent: "qmlparsAPP/1.1.46" },
  server: { androidScheme: 'https', url: "https://jy.wl.gd.cn/Android", cleartext: false },
  plugins: { SplashScreen: { launchShowDuration: 3000, backgroundColor: "#0f172a", androidScaleType: 'CENTER_CROP' } }
};
export default config;

# بسته‌بندی نسخه اندروید (APK) — همراه حساب

این مخزن شامل فایل پیکربندی `capacitor.config.ts` برای بسته‌بندی وب‌اپلیکیشن همراه حساب با **Capacitor** است.

> توجه: تولید فایل نصب‌شدنی `.apk` نیازمند ابزارهای **Android SDK / Gradle / Java JDK 17+** است و در محیط وب قابل کامپایل مستقیم نیست.

## مراحل ساخت APK

1. بیلد نسخه نهایی وب:
   ```bash
   npm run build
   ```

2. نصب ابزارهای Capacitor Android در محیط لوکال:
   ```bash
   npm install @capacitor/cli @capacitor/android
   npx cap add android
   npx cap sync android
   ```

3. در فایل `capacitor.config.ts`، در صورت نیاز به اتصال مستقیم اپ اندروید به سرور مرکزی آنلاین، مقدار `server.url` را روی آدرس HTTPS سرور مستقرشده تنظیم کرده و دوباره `npx cap sync android` اجرا کنید.

4. باز کردن پروژه در Android Studio یا بیلد از طریق Gradle:
   ```bash
   npx cap open android
   ```
   یا:
   ```bash
   cd android && ./gradlew assembleDebug
   ```
   فایل خروجی در مسیر `android/app/build/outputs/apk/debug/app-debug.apk` قرار می‌گیرد.

## نکته درباره تصاویر محلی چک‌ها
تصاویر رو و پشت چک‌ها در IndexedDB همان دستگاه ذخیره می‌شوند و به سرور مرکزی ارسال نمی‌گردند. در نسخه اندروید نیز از بخش «بیشتر ← پشتیبان تصاویر محلی» برای تهیه و بازیابی نسخه پشتیبان استفاده کنید.

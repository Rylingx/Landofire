LAND OF FIRE — Native C++ Android Prototype (v0.2, güncəllənmiş)

Android NativeActivity + C++17 + OpenGL ES 2.0.

Güncəllənmə (v0.2):
- targetSdk/compileSdk 36 (Google Play-in 31 Avqust 2026 tələbi)
- AGP 8.12.0, Gradle 8.13 (wrapper daxildir), NDK 28.2 (16 KB page size dəstəyi)
- native_app_glue birbaşa .so-ya daxil edildi (statik kitabxana + app_dummy əvəzinə)
- ABI-lər: arm64-v8a, armeabi-v7a, x86_64
- Kod düzəlişləri: depth buffer yox idi (EGL_DEPTH_SIZE əlavə edildi), joystick yalnız barmaq
  hərəkət edəndə işləyirdi (indi hər kadrda, dt ilə), pəncərə ölçüsü dəyişəndə viewport yenilənir,
  ALooper_pollAll -> ALooper_pollOnce, EGL düzgün bağlanır.

APK-nı necə almaq olar:

A) Yalnız telefonla (GitHub Actions, pulsuz):
 1. github.com-da pulsuz hesab açın, yeni repo yaradın (məs. LandOfFire).
 2. Bu qovluğun BÜTÜN məzmununu (.github qovluğu daxil) repoya yükləyin.
 3. Repo > Actions > "Build APK" > Run workflow (yükləmədən sonra özü də başlayır).
 4. ~5-10 dəqiqəyə bitir. İşin səhifəsində "Artifacts" bölməsindən LandOfFire-apk yükləyin (zip).
 5. Zip-i açın: app-debug.apk və ya app-release.apk. Quraşdırın ("naməlum mənbələrə icazə" lazım ola bilər).

B) Kompüterdə Android Studio ilə:
 1. Layihəni açın, Gradle sync gözləyin (SDK 36, NDK 28.2.13676358, CMake 3.22.1 avtomatik yüklənir).
 2. Build > Build APK(s)  və ya terminalda:  ./gradlew assembleDebug
 3. APK: app/build/outputs/apk/debug/app-debug.apk

Qeydlər:
- release APK debug açarı ilə imzalanır (şəxsi istifadə üçün). Google Play üçün öz keystore-unuzu qoşun
  və AAB qurun (./gradlew bundleRelease).
- Oyun hələ prototipdir: şəhər blokları, oyunçu bloku, sol tərəfdə joystick.

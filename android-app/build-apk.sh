#!/usr/bin/env bash
# Bangun APK YORUNIME manual tanpa Gradle/Capacitor/dependensi eksternal:
#   vite build -> aapt2 compile/link -> javac -> d8 -> zipalign -> apksigner
#
# Prasyarat: JDK 17 + Android SDK (platform android-34, build-tools 34.0.0).
# Di mesin ini: source ~/workspace/android-toolchain/env.sh
#
# Pakai:
#   ./build-apk.sh [output.apk]
# Env opsional:
#   SKIP_WEB_BUILD=1   pakai dist/ yang sudah ada (harus hasil build APK!)
#   RESOLVER_BASE_URL  default https://yorunime-self.vercel.app
#
# PENTING: build web untuk APK wajib memakai VITE_RESOLVER_BASE_URL ke
# origin production, karena di dalam APK tidak ada function /api/resolve
# lokal; custom player donghua/anime memanggil resolver production
# (yang sudah ber-CORS Access-Control-Allow-Origin: *).
#
# Signing memakai keystore debug lokal (dibuat otomatis bila belum ada,
# alias androiddebugkey, password "android" — standar debug). Keystore
# TIDAK boleh masuk repo publik; lihat .gitignore. Untuk rilis Play Store
# perlu keystore rilis sendiri + AAB.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$APP_DIR/.." && pwd)"
OUTPUT="${1:-$HOME/workspace/your_files/yorunime.apk}"
RESOLVER_BASE_URL="${RESOLVER_BASE_URL:-https://yorunime-self.vercel.app}"
BUILD_DIR="$APP_DIR/build"
KEYSTORE="$APP_DIR/debug.keystore"

if [ -f "$HOME/workspace/android-toolchain/env.sh" ]; then
  # shellcheck disable=SC1091
  source "$HOME/workspace/android-toolchain/env.sh"
fi

: "${ANDROID_HOME:?ANDROID_HOME belum diset (source env.sh toolchain)}"
BUILD_TOOLS="$ANDROID_HOME/build-tools/34.0.0"
ANDROID_JAR="$ANDROID_HOME/platforms/android-34/android.jar"
AAPT2="$BUILD_TOOLS/aapt2"
D8="$BUILD_TOOLS/d8"
ZIPALIGN="$BUILD_TOOLS/zipalign"
APKSIGNER="$BUILD_TOOLS/apksigner"

for tool in "$AAPT2" "$D8" "$ZIPALIGN" "$APKSIGNER" "$ANDROID_JAR"; do
  [ -e "$tool" ] || { echo "Tidak ditemukan: $tool" >&2; exit 1; }
done
command -v javac >/dev/null || { echo "javac tidak ditemukan (JDK 17?)" >&2; exit 1; }
command -v keytool >/dev/null || { echo "keytool tidak ditemukan" >&2; exit 1; }
command -v zip >/dev/null || { echo "zip tidak ditemukan" >&2; exit 1; }

# 1. Build web dengan resolver production.
if [ "${SKIP_WEB_BUILD:-0}" != "1" ]; then
  echo "==> vite build (VITE_RESOLVER_BASE_URL=$RESOLVER_BASE_URL)"
  (cd "$PROJECT_DIR" && VITE_RESOLVER_BASE_URL="$RESOLVER_BASE_URL" npm run build)
fi
[ -f "$PROJECT_DIR/dist/index.html" ] || { echo "dist/index.html tidak ada" >&2; exit 1; }
if ! grep -rq "yorunime-self.vercel.app" "$PROJECT_DIR/dist/assets/" ; then
  echo "PERINGATAN: bundle dist tidak memuat host resolver production!" >&2
  echo "Build ulang tanpa SKIP_WEB_BUILD." >&2
  exit 1
fi

# 2. Siapkan assets/www dari dist (tanpa sw.js: lihat MainActivity).
echo "==> staging assets"
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/assets/www" "$BUILD_DIR/classes" "$BUILD_DIR/dex" "$BUILD_DIR/res-compiled"
cp -R "$PROJECT_DIR/dist/." "$BUILD_DIR/assets/www/"
rm -f "$BUILD_DIR/assets/www/sw.js"

# 3. Compile + link resource & manifest & assets.
echo "==> aapt2 compile/link"
"$AAPT2" compile --dir "$APP_DIR/res" -o "$BUILD_DIR/res-compiled/res.zip"
"$AAPT2" link \
  -o "$BUILD_DIR/unsigned.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$APP_DIR/AndroidManifest.xml" \
  -A "$BUILD_DIR/assets" \
  --min-sdk-version 24 \
  --target-sdk-version 34 \
  --version-code 1 \
  --version-name 1.0 \
  "$BUILD_DIR/res-compiled/res.zip"

# 4. Compile Java -> dex.
echo "==> javac + d8"
javac -encoding UTF-8 -source 8 -target 8 -bootclasspath "$ANDROID_JAR" \
  -d "$BUILD_DIR/classes" \
  "$APP_DIR/src/id/yorunime/app/MainActivity.java"
"$D8" --min-api 24 --lib "$ANDROID_JAR" \
  --output "$BUILD_DIR/dex" \
  "$BUILD_DIR"/classes/id/yorunime/app/*.class

# 5. Masukkan classes.dex, zipalign, sign.
echo "==> package + zipalign + sign (debug keystore)"
(cd "$BUILD_DIR/dex" && zip -q "$BUILD_DIR/unsigned.apk" classes.dex)
"$ZIPALIGN" -f -p 4 "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/aligned.apk"

if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" \
    -storepass android -keypass android \
    -alias androiddebugkey \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Android Debug,O=Android,C=US" >/dev/null
  echo "keystore debug dibuat: $KEYSTORE (jangan commit)"
fi

mkdir -p "$(dirname "$OUTPUT")"
"$APKSIGNER" sign \
  --ks "$KEYSTORE" \
  --ks-pass pass:android \
  --key-pass pass:android \
  --ks-key-alias androiddebugkey \
  --out "$OUTPUT" \
  "$BUILD_DIR/aligned.apk"

# 6. Verifikasi.
echo "==> apksigner verify"
"$APKSIGNER" verify --verbose "$OUTPUT"
echo "==> aapt2 dump badging"
"$AAPT2" dump badging "$OUTPUT" | head -8
echo "==> selesai: $OUTPUT ($(du -h "$OUTPUT" | cut -f1))"

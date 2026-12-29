#!/usr/bin/env bash
# Crée le projet Android autour de l'application web. À lancer dans mobile/, avec ../dist déjà construit.
set -euo pipefail
rm -rf www android && cp -r ../dist www && rm -f www/sw.js
npx cap add android
cd android
main=app/src/main pkg=$main/java/io/github/chattihoudhayfa123_jpg/raccord
mkdir -p $pkg && cp ../plugin/*.java $pkg/
sed -i -E 's/minSdkVersion = [0-9]+/minSdkVersion = 29/' variables.gradle
sed -i -E "s/versionName \"[^\"]*\"/versionName \"${VERSION:-1.0.0}\"/; s/versionCode [0-9]+/versionCode ${CODE:-1}/" app/build.gradle
sed -i 's#</manifest>#    <uses-permission android:name="android.permission.CAMERA" />\n    <uses-permission android:name="android.permission.RECORD_AUDIO" />\n    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />\n    <uses-feature android:name="android.hardware.camera" android:required="false" />\n    <uses-feature android:name="android.hardware.microphone" android:required="false" />\n</manifest>#' $main/AndroidManifest.xml
find $main/res -name 'splash.png' -delete
# Capacitor peint les barres du système avec le fond de fenêtre du thème.
sed -i -E 's#(<style name="AppTheme.NoActionBar"[^>]*>)#\1\n        <item name="android:windowBackground">@color/ic_launcher_background</item>#' $main/res/values/styles.xml
grep -q windowBackground $main/res/values/styles.xml
cp -r ../res/* $main/res/
if [ -n "${KEYSTORE:-}" ]; then
  cat >> app/build.gradle <<'G'
android {
    signingConfigs { release { storeFile file(System.getenv("KEYSTORE")); storeType "pkcs12"; storePassword System.getenv("KEYSTORE_PASSWORD"); keyAlias "raccord"; keyPassword System.getenv("KEYSTORE_PASSWORD") } }
    buildTypes { release { signingConfig signingConfigs.release } }
}
G
fi
grep -q RECORD_AUDIO $main/AndroidManifest.xml && grep -q 'minSdkVersion = 29' variables.gradle

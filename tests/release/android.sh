#!/usr/bin/env bash
# Installe l'APK, l'ouvre et vérifie que l'application est affichée sans plantage.
set -euo pipefail
app=io.github.chattihoudhayfa123_jpg.raccord
adb install -r envoi/Raccord-Android.apk
adb logcat -c
adb shell monkey -p $app -c android.intent.category.LAUNCHER 1
sleep 25
adb exec-out screencap -p > capture-android.png
# Le contenu web n'apparaît dans la description de l'écran qu'après une première lecture.
vu=non
for essai in 1 2 3 4 5 6; do
  adb shell uiautomator dump /sdcard/vue.xml >/dev/null && adb pull /sdcard/vue.xml capture-vue.xml >/dev/null
  if grep -qE 'text="(New project|Nouveau projet)"' capture-vue.xml; then vu=oui; break; fi
  sleep 5
done
adb logcat -d > capture-journal.txt
adb shell pidof $app
if grep -q "FATAL EXCEPTION" capture-journal.txt; then grep -A20 "FATAL EXCEPTION" capture-journal.txt; exit 1; fi
echo "écran d'accueil affiché : $vu"
[ $vu = oui ]

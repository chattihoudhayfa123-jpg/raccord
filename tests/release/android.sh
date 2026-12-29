#!/usr/bin/env bash
# Installe l'APK, l'ouvre et vérifie que l'application est affichée sans plantage.
set -euo pipefail
app=io.github.chattihoudhayfa123_jpg.raccord
adb install -r envoi/Raccord-Android.apk
adb logcat -c
adb shell monkey -p $app -c android.intent.category.LAUNCHER 1
sleep 25
adb exec-out screencap -p > capture-android.png
adb shell uiautomator dump /sdcard/vue.xml >/dev/null && adb pull /sdcard/vue.xml capture-vue.xml >/dev/null
adb logcat -d > capture-journal.txt
adb shell pidof $app
if grep -q "FATAL EXCEPTION" capture-journal.txt; then grep -A20 "FATAL EXCEPTION" capture-journal.txt; exit 1; fi
grep -oE 'text="[^"]{3,}"' capture-vue.xml | head -20
grep -qE 'New project|Nouveau projet|New edit|Nouveau montage|Raccord' capture-vue.xml

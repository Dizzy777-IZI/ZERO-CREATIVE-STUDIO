#!/usr/bin/env bash
set -euo pipefail

echo "=== Android emulator preflight: ADB and OS readiness (Chrome is not launched here) ==="
adb version
adb devices -l

ready=0
for attempt in $(seq 1 24); do
  state="$(adb get-state 2>/dev/null || true)"
  boot="$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)"
  animation="$(adb shell getprop init.svc.bootanim 2>/dev/null | tr -d '\r' || true)"
  echo "preflight attempt=$attempt/24 adb_state=${state:-unavailable} boot_completed=${boot:-unavailable} boot_animation=${animation:-unavailable}"
  if [[ "$state" == "device" && "$boot" == "1" ]]; then
    ready=1
    break
  fi
  sleep 5
done

if [[ "$ready" != "1" ]]; then
  echo "=== ADB devices ==="
  adb devices -l || true
  echo "=== emulator properties ==="
  adb shell getprop 2>&1 | tail -n 100 || true
  echo "=== recent Android logcat ==="
  adb logcat -d -t 1200 2>&1 | tail -n 350 || true
  exit 1
fi

echo "=== Android OS/resource snapshot before browser startup ==="
adb shell getprop ro.build.version.release
adb shell getprop ro.build.version.sdk
adb shell cat /sys/devices/system/cpu/online
adb shell head -n 8 /proc/meminfo
adb shell df -h /data
adb shell dumpsys activity activities | head -n 50
adb shell pm path com.android.chrome
echo "=== Android emulator preflight passed; Chrome launch happens in the next phase ==="

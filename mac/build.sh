#!/bin/bash
# Builds build/Tonewright.app. Safe to run repeatedly.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
BUILD="$ROOT/build"
APP="$BUILD/Tonewright.app"
WORK="$BUILD/.work"
export TMPDIR="$WORK/tmp"

rm -rf "$APP" "$WORK/icon.iconset" "$WORK/Tonewright.icns"
mkdir -p "$WORK/tmp" "$WORK/modcache" "$APP/Contents/MacOS" "$APP/Contents/Resources"

echo "Compiling app"
swiftc -O -swift-version 5 -target arm64-apple-macos13.3 -module-cache-path "$WORK/modcache" \
  "$HERE/main.swift" "$HERE/Bridge.swift" "$HERE/Net.swift" "$HERE/SelfTest.swift" \
  -o "$APP/Contents/MacOS/Tonewright"

echo "Drawing icon"
swiftc -O -module-cache-path "$WORK/modcache" "$HERE/makeicon.swift" -o "$WORK/makeicon"
"$WORK/makeicon" "$WORK/icon.iconset"
iconutil -c icns "$WORK/icon.iconset" -o "$APP/Contents/Resources/Tonewright.icns"

echo "Assembling bundle"
rsync -a --delete --exclude '.DS_Store' "$ROOT/app/" "$APP/Contents/Resources/app/"
cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>app.tonewright.mac</string>
  <key>CFBundleName</key><string>Tonewright</string>
  <key>CFBundleDisplayName</key><string>Tonewright</string>
  <key>CFBundleExecutable</key><string>Tonewright</string>
  <key>CFBundleIconFile</key><string>Tonewright</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.1</string>
  <key>CFBundleVersion</key><string>0.1</string>
  <key>LSMinimumSystemVersion</key><string>13.3</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.music</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSPrincipalClass</key><string>NSApplication</string>
</dict></plist>
PLIST

echo "Signing (ad hoc)"
codesign --force --sign - --identifier app.tonewright.mac "$APP"
codesign --verify --strict "$APP"
echo "Built $APP"

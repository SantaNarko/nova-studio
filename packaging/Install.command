#!/bin/bash
# Nova Studio installer for macOS (macOS 11 Big Sur or newer)
# Copies Nova Studio to Applications and lets macOS open it (the app is not signed by Apple).
cd "$(dirname "$0")"
APP="Nova Studio.app"
DEST="/Applications/$APP"
if [ ! -d "$APP" ]; then echo "Could not find \"$APP\" next to this file."; read -n 1 -s -r -p "Press any key to close"; exit 1; fi
echo "Installing Nova Studio to /Applications…"
osascript -e 'tell application "Nova Studio" to quit' >/dev/null 2>&1
rm -rf "$DEST"
cp -R "$APP" "/Applications/" || { echo "Copy failed. Try: sudo \"$0\""; exit 1; }
echo "Allowing macOS to open it…"
xattr -cr "$DEST"
codesign --force --deep --sign - "$DEST" >/dev/null 2>&1 || echo "(codesign skipped)"
echo "Done. Opening Nova Studio…"
open "$DEST"

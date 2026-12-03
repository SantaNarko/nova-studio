#!/bin/sh
# Nova Studio installer for any Linux (no root needed): installs into your home folder.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
DEST="$HOME/.local/share/nova-studio"
echo "Installing Nova Studio to $DEST …"
rm -rf "$DEST"; mkdir -p "$DEST" "$HOME/.local/bin" "$HOME/.local/share/applications" "$HOME/.local/share/icons/hicolor/512x512/apps"
cp -R "$HERE/app/." "$DEST/"
ln -sf "$DEST/nova-studio" "$HOME/.local/bin/nova-studio"
cp "$HERE/nova-studio.png" "$HOME/.local/share/icons/hicolor/512x512/apps/nova-studio.png"
sed "s#^Exec=.*#Exec=\"$DEST/nova-studio\" %U#" "$HERE/nova-studio.desktop" > "$HOME/.local/share/applications/nova-studio.desktop"
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$HOME/.local/share/applications" || true
echo "Done. Find Nova Studio in your apps menu, or run: nova-studio"

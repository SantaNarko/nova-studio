#!/bin/bash
# Builds Nova Studio for Mac (arm64 + x64 .zip) and Linux (.deb + .tar.gz) into dist/
set -e
cd "$(dirname "$0")/.."
V=$(node -p "require('./package.json').version")
IGN='^/(out|outx|dist|packaging|installer\.nsi|assets/rcedit-x64\.exe|assets/icon\.icns|README\.md|\.gitignore|LICENSE)'
rm -rf outx && mkdir -p dist
for A in arm64 x64; do
  npx @electron/packager . "Nova Studio" --platform=darwin --arch=$A --out=outx --overwrite --asar --icon=assets/icon.icns \
    --app-bundle-id=com.vakaris.novastudio --app-category-type=public.app-category.developer-tools --ignore="$IGN" --app-version=$V >/dev/null
  S="outx/mac-$A/Nova Studio"; mkdir -p "$S"
  mv "outx/Nova Studio-darwin-$A/Nova Studio.app" "$S/"
  cp packaging/Install.command packaging/"READ ME.txt" LICENSE "$S/"; chmod +x "$S/Install.command"
  (cd "outx/mac-$A" && rm -f "../../dist/Nova-Studio-$V-mac-$A.zip" && zip -qry "../../dist/Nova-Studio-$V-mac-$A.zip" "Nova Studio")
done
npx @electron/packager . nova-studio --platform=linux --arch=x64 --out=outx --overwrite --asar --icon=assets/icon.png \
  --executable-name=nova-studio --ignore="$IGN" --app-version=$V >/dev/null
L=outx/nova-studio-linux-x64
# .deb
D=outx/deb; rm -rf $D; mkdir -p $D/DEBIAN $D/opt/nova-studio $D/usr/bin $D/usr/share/applications $D/usr/share/icons/hicolor/512x512/apps
cp -R $L/. $D/opt/nova-studio/
ln -s /opt/nova-studio/nova-studio $D/usr/bin/nova-studio
cp packaging/nova-studio.desktop $D/usr/share/applications/
cp assets/icon.png $D/usr/share/icons/hicolor/512x512/apps/nova-studio.png
SIZE=$(du -sk $D/opt | cut -f1)
cat > $D/DEBIAN/control <<CTL
Package: nova-studio
Version: $V
Section: devel
Priority: optional
Architecture: amd64
Installed-Size: $SIZE
Depends: libgtk-3-0 | libgtk-3-0t64, libnss3, libgbm1, libasound2 | libasound2t64, libxss1, libsecret-1-0, xdg-utils
Maintainer: Vakaris Jonas Jankauskas <noreply@github.com>
Homepage: https://github.com/Vakajank-cy/nova-studio
Description: Nova Studio - build apps for iPhone, Android, Windows, Linux, Mac and the web
 An app studio with live preview, a visual designer, Git and cloud builds.
CTL
printf '#!/bin/sh\nchmod 4755 /opt/nova-studio/chrome-sandbox || true\nif command -v update-desktop-database >/dev/null 2>&1; then update-desktop-database -q || true; fi\n' > $D/DEBIAN/postinst
chmod 755 $D/DEBIAN/postinst
fakeroot dpkg-deb --build --root-owner-group $D "dist/nova-studio_${V}_amd64.deb" >/dev/null 2>&1 || dpkg-deb --build --root-owner-group $D "dist/nova-studio_${V}_amd64.deb" >/dev/null
# .tar.gz (any Linux)
T=outx/tar/nova-studio-$V-linux-x64; rm -rf outx/tar; mkdir -p $T
cp -R $L $T/app; cp packaging/linux-install.sh $T/install.sh; chmod +x $T/install.sh
cp packaging/nova-studio.desktop $T/; cp assets/icon.png $T/nova-studio.png; cp LICENSE $T/
tar -C outx/tar -czf "dist/Nova-Studio-$V-linux-x64.tar.gz" "nova-studio-$V-linux-x64"
ls -la dist

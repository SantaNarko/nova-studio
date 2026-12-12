#!/usr/bin/env bash
# Nova Studio – builds your own Android OS (AOSP) for the Android emulator.
# Usage: bash scripts/build.sh            (the source goes to ~/nova-aosp; change with NOVA_AOSP_DIR=...)
set -euo pipefail
PROJ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CFG="$PROJ/nova-os.json"
OUT="$PROJ/build/android-os"
mkdir -p "$OUT"
exec > >(tee -a "$OUT/build.log") 2>&1
say(){ printf '\n▶ %s\n' "$*"; }
fail(){ printf '\n✗ %s\n' "$1"; exit "${2:-1}"; }
cfg(){ python3 -c "import json,sys;print(json.load(open(sys.argv[1])).get(sys.argv[2]) or sys.argv[3])" "$CFG" "$1" "$2"; }

echo "=== $(date) ==="
say "Checking this computer"
[ "$(uname -s)" = Linux ] || fail "Android (AOSP) can only be built on Linux. On Windows Nova Studio uses WSL."
command -v python3 >/dev/null || fail "python3 is missing. Run: sudo apt-get install -y python3" 3
SLUG=$(cfg slug novaos)
BRANCH=$(cfg branch android-latest-release)
SRC="${NOVA_AOSP_DIR:-$HOME/nova-aosp}"
mkdir -p "$SRC"
RAM=$(awk '/MemTotal/{printf "%d", ($2/1048576)+0.5}' /proc/meminfo)
CPUS=$(nproc)
FREE=$(df -BG --output=avail "$SRC" | tail -1 | tr -dc 0-9)
echo "  memory: ${RAM} GB · CPU cores: ${CPUS} · free space: ${FREE} GB in ${SRC}"
NEED=250; [ -d "$SRC/.repo" ] && NEED=60
[ "$FREE" -ge "$NEED" ] || fail "Not enough disk space: ${FREE} GB free, at least ${NEED} GB needed (400 GB recommended)."
[ "$RAM" -ge 14 ] || fail "Not enough memory: ${RAM} GB. Android needs at least 16 GB (32–64 GB recommended)."
[ "$RAM" -ge 30 ] || echo "  ⚠ With ${RAM} GB the build works but is slow (it can take 8+ hours)."

say "Checking build tools"
command -v dpkg >/dev/null || fail "This script needs Ubuntu or Debian."
PKGS="git gnupg flex bison build-essential zip curl zlib1g-dev libc6-dev-i386 x11proto-core-dev libx11-dev lib32z1-dev libgl1-mesa-dev libxml2-utils xsltproc unzip fontconfig python3 rsync"
MISSING=""
for p in $PKGS; do dpkg -s "$p" >/dev/null 2>&1 || MISSING="$MISSING $p"; done
if [ -n "$MISSING" ]; then
  if sudo -n true 2>/dev/null; then
    sudo apt-get update -qq && sudo DEBIAN_FRONTEND=noninteractive apt-get install -y $MISSING
  else
    echo "  Some build tools are missing. Open the Ubuntu terminal and run this once (it asks for your Linux password):"
    echo
    echo "    sudo apt-get update && sudo apt-get install -y$MISSING"
    echo
    fail "Then press Build again." 3
  fi
fi
export PATH="$HOME/bin:$PATH"
if ! command -v repo >/dev/null; then
  mkdir -p "$HOME/bin"
  curl -fsSL https://storage.googleapis.com/git-repo-downloads/repo -o "$HOME/bin/repo"
  chmod +x "$HOME/bin/repo"
fi
git config --global user.name >/dev/null || git config --global user.name "Nova Studio"
git config --global user.email >/dev/null || git config --global user.email "nova@localhost"
git config --global color.ui false

say "Getting the Android source ($BRANCH) – the first time this downloads ~100 GB"
cd "$SRC"
[ -d .repo ] || repo init -u https://android.googlesource.com/platform/manifest -b "$BRANCH" --partial-clone --clone-filter=blob:limit=10M < /dev/null
[ -f .repo/repo/repo ] && cp .repo/repo/repo "$HOME/bin/repo" 2>/dev/null || true
SJ=$CPUS; [ "$SJ" -gt 8 ] && SJ=8
ok=""
for i in 1 2 3; do
  if repo sync -c -j"$SJ" --no-tags --optimized-fetch; then ok=1; break; fi
  echo "  download stopped, trying again ($i/3)…"; sleep 30
done
[ -n "$ok" ] || fail "Could not download the Android source. Check the internet and press Build again (it continues where it stopped)."

say "Adding your OS settings"
DEV="$SRC/device/nova/$SLUG"
rm -rf "$DEV"; mkdir -p "$DEV"
rsync -a "$PROJ/device/" "$DEV/"
BASE=$(find device/generic/goldfish build/make/target/product -name sdk_phone64_x86_64.mk 2>/dev/null | head -1)
[ -n "$BASE" ] || fail "Could not find the emulator phone (sdk_phone64_x86_64.mk) in this Android version."
sed -i "s#@BASE_MK@#$BASE#" "$DEV/nova_$SLUG.mk"
echo "  based on $BASE"

say "Building Android – hours the first time, much faster afterwards"
JOBS=$(( RAM / 2 )); [ "$JOBS" -lt 2 ] && JOBS=2; [ "$JOBS" -gt "$CPUS" ] && JOBS=$CPUS
set +eu
source build/envsetup.sh >/dev/null
T=""
for rc in aosp_current trunk_staging ""; do
  t="nova_$SLUG${rc:+-$rc}-userdebug"
  if lunch "$t" >/dev/null 2>&1; then T="$t"; break; fi
done
[ -n "$T" ] || fail "Android did not accept the target nova_$SLUG."
echo "  target: $T · parallel jobs: $JOBS"
m -j"$JOBS" || fail "The Android build failed. The end of build/android-os/build.log shows why."
say "Packing the emulator image"
m -j"$JOBS" emu_img_zip || fail "Packing the emulator image failed."
ZIP=$(ls -t "$ANDROID_PRODUCT_OUT"/sdk-repo-linux-system-images*.zip out/host/linux-x86/sdk/*/sdk-repo-linux-system-images*.zip 2>/dev/null | head -1)
[ -n "$ZIP" ] || fail "The build finished, but the emulator image was not found."
cp "$ZIP" "$OUT/$SLUG-android-os.zip"
say "Done!"
echo "  Your Android: $OUT/$SLUG-android-os.zip"
echo "  In Nova Studio press Run to start it in the Android emulator."

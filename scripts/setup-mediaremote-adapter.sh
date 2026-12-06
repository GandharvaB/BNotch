#!/usr/bin/env bash
set -euo pipefail

# Pinned release of ungive/mediaremote-adapter (BSD-3-Clause License).
# Required on macOS 15.4+ where Apple blocks direct MediaRemote access from
# third-party processes. The system /usr/bin/perl binary loads the compiled
# MediaRemoteAdapter.framework and streams Now Playing JSON lines over stdout.
PINNED_TAG="v0.8.0"
ARCHIVE_URL="https://github.com/ungive/mediaremote-adapter/archive/refs/tags/${PINNED_TAG}.tar.gz"

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="${ROOT_DIR}/src-tauri/resources/mediaremote-adapter"
mkdir -p "${OUT_DIR}"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

echo "Fetching ungive/mediaremote-adapter ${PINNED_TAG}..."
curl -fsSL "${ARCHIVE_URL}" -o "${TMP_DIR}/adapter.tar.gz"
tar -xzf "${TMP_DIR}/adapter.tar.gz" -C "${TMP_DIR}"
SRC_DIR="${TMP_DIR}/mediaremote-adapter-${PINNED_TAG#v}"

cp "${SRC_DIR}/LICENSE" "${OUT_DIR}/LICENSE.mediaremote-adapter"
cp "${SRC_DIR}/bin/mediaremote-adapter.pl" "${OUT_DIR}/mediaremote-adapter.pl"
chmod +x "${OUT_DIR}/mediaremote-adapter.pl"

if command -v cmake >/dev/null 2>&1; then
  echo "Building MediaRemoteAdapter.framework with CMake..."
  cmake -S "${SRC_DIR}" -B "${TMP_DIR}/build" \
    -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_OSX_ARCHITECTURES="arm64;x86_64"
  cmake --build "${TMP_DIR}/build" --config Release
  rm -rf "${OUT_DIR}/MediaRemoteAdapter.framework"
  cp -R "${TMP_DIR}/build/MediaRemoteAdapter.framework" "${OUT_DIR}/MediaRemoteAdapter.framework"
else
  echo "CMake not found; building MediaRemoteAdapter.framework directly with clang..."
  FW_DIR="${OUT_DIR}/MediaRemoteAdapter.framework"
  rm -rf "${FW_DIR}"
  mkdir -p "${FW_DIR}/Versions/A/Headers" "${FW_DIR}/Versions/A/Resources"
  cp "${SRC_DIR}/include/MediaRemoteAdapter.h" "${FW_DIR}/Versions/A/Headers/MediaRemoteAdapter.h"
  OBJC_SRCS=$(find "${SRC_DIR}/src/adapter" "${SRC_DIR}/src/private" "${SRC_DIR}/src/utility" -name '*.m')
  /usr/bin/clang -dynamiclib -fobjc-arc -fvisibility=default -O2 \
    -arch arm64 -arch x86_64 \
    -I"${SRC_DIR}/include" \
    -I"${SRC_DIR}/src" \
    -framework Foundation -framework AppKit -framework UniformTypeIdentifiers \
    -install_name "@rpath/MediaRemoteAdapter.framework/Versions/A/MediaRemoteAdapter" \
    ${OBJC_SRCS} -o "${FW_DIR}/Versions/A/MediaRemoteAdapter"
  cat > "${FW_DIR}/Versions/A/Resources/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>en</string>
  <key>CFBundleExecutable</key>
  <string>MediaRemoteAdapter</string>
  <key>CFBundleIdentifier</key>
  <string>com.vandenbe.MediaRemoteAdapter</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>MediaRemoteAdapter</string>
  <key>CFBundlePackageType</key>
  <string>FMWK</string>
  <key>CFBundleShortVersionString</key>
  <string>0.1</string>
  <key>CFBundleVersion</key>
  <string>0.1.0</string>
</dict>
</plist>
PLIST
  ln -s A "${FW_DIR}/Versions/Current"
  ln -s Versions/Current/Headers "${FW_DIR}/Headers"
  ln -s Versions/Current/MediaRemoteAdapter "${FW_DIR}/MediaRemoteAdapter"
  ln -s Versions/Current/Resources "${FW_DIR}/Resources"
  codesign --force --deep --sign - "${FW_DIR}"
fi

echo "Installed mediaremote-adapter (${PINNED_TAG}) into ${OUT_DIR}"

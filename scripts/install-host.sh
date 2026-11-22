#!/usr/bin/env bash
set -euo pipefail

# Aether Browser Bridge - Linux & macOS Native Messaging Host Installer
# Usage: ./scripts/install-host.sh [--extension-id <CHROME_EXTENSION_ID>] [--firefox]

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
RUN_HOST_SH="$PROJECT_ROOT/host/run-host.sh"
HOST_NAME="com.antigravity.browser_bridge"

EXTENSION_ID=""
INSTALL_FIREFOX=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    -e|--extension-id)
      EXTENSION_ID="${2:-}"
      shift 2
      ;;
    --firefox)
      INSTALL_FIREFOX=true
      shift
      ;;
    -h|--help)
      echo "Usage: $0 [--extension-id <CHROME_EXTENSION_ID>] [--firefox]"
      exit 0
      ;;
    *)
      if [[ -z "$EXTENSION_ID" ]]; then
        EXTENSION_ID="$1"
        shift
      else
        echo "Unknown argument: $1" >&2
        exit 1
      fi
      ;;
  esac
done

chmod +x "$RUN_HOST_SH"

OS="$(uname -s)"
CHROME_DIRS=()
FIREFOX_DIRS=()

if [[ "$OS" == "Linux" ]]; then
  CHROME_DIRS=(
    "$HOME/.config/google-chrome/NativeMessagingHosts"
    "$HOME/.config/chromium/NativeMessagingHosts"
    "$HOME/.config/BraveSoftware/Brave-Browser/NativeMessagingHosts"
    "$HOME/.config/microsoft-edge/NativeMessagingHosts"
  )
  FIREFOX_DIRS=(
    "$HOME/.mozilla/native-messaging-hosts"
  )
elif [[ "$OS" == "Darwin" ]]; then
  CHROME_DIRS=(
    "$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
    "$HOME/Library/Application Support/Chromium/NativeMessagingHosts"
    "$HOME/Library/Application Support/BraveSoftware/Brave-Browser/NativeMessagingHosts"
    "$HOME/Library/Application Support/Microsoft Edge/NativeMessagingHosts"
  )
  FIREFOX_DIRS=(
    "$HOME/Library/Application Support/Mozilla/NativeMessagingHosts"
  )
else
  echo "Unsupported OS: $OS (use scripts/install-host.ps1 on Windows)" >&2
  exit 1
fi

# Always allow the Chrome Web Store extension ID plus any user-supplied unpacked ID
ORIGINS='"chrome-extension://oefgmdiklgbklpkbmfdhjplokeijgfee/"'
if [[ -n "$EXTENSION_ID" && "$EXTENSION_ID" != "oefgmdiklgbklpkbmfdhjplokeijgfee" ]]; then
  ORIGINS="$ORIGINS,
    \"chrome-extension://$EXTENSION_ID/\""
fi

CHROME_MANIFEST_JSON=$(cat <<EOF
{
  "name": "$HOST_NAME",
  "description": "Aether Browser Bridge Native Messaging Host",
  "path": "$RUN_HOST_SH",
  "type": "stdio",
  "allowed_origins": [
    $ORIGINS
  ]
}
EOF
)

installed_any=false
for dir in "${CHROME_DIRS[@]}"; do
  parent_dir="$(dirname "$dir")"
  if [[ -d "$parent_dir" ]]; then
    mkdir -p "$dir"
    echo "$CHROME_MANIFEST_JSON" > "$dir/$HOST_NAME.json"
    echo "[+] Installed Chrome-compatible host manifest: $dir/$HOST_NAME.json"
    installed_any=true
  fi
done

if [[ "$installed_any" == false ]]; then
  # Default to Google Chrome path on Linux/macOS even if Chrome hasn't created the profile dir yet
  default_dir="${CHROME_DIRS[0]}"
  mkdir -p "$default_dir"
  echo "$CHROME_MANIFEST_JSON" > "$default_dir/$HOST_NAME.json"
  echo "[+] Installed host manifest to default path: $default_dir/$HOST_NAME.json"
fi

if [[ "$INSTALL_FIREFOX" == true || -d "$HOME/.mozilla" || -d "$HOME/Library/Application Support/Mozilla" ]]; then
  FIREFOX_MANIFEST_JSON=$(cat <<EOF
{
  "name": "$HOST_NAME",
  "description": "Aether Native Messaging Host Bridge for AI Agents (Firefox)",
  "path": "$RUN_HOST_SH",
  "type": "stdio",
  "allowed_extensions": [
    "aether@studiodao.com"
  ]
}
EOF
)
  for dir in "${FIREFOX_DIRS[@]}"; do
    mkdir -p "$dir"
    echo "$FIREFOX_MANIFEST_JSON" > "$dir/$HOST_NAME.json"
    echo "[+] Installed Firefox host manifest: $dir/$HOST_NAME.json"
  done
fi

echo "Native Messaging Host registration complete."

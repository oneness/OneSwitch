#!/usr/bin/env bash
# Run a throwaway GNOME Shell that loads this checkout, so extension edits can be
# tested without logging out. Closing the window and re-running is the whole
# "reload": a running shell never re-reads extension code, because GJS caches ES
# modules per URI for the life of the process and the shell's ReloadExtension
# D-Bus method is declared but not implemented.
#
#   scripts/gnome-dev-shell.sh                 # windowed shell
#   scripts/gnome-dev-shell.sh --headless      # no window, for scripted checks
#   scripts/gnome-dev-shell.sh --monitor 1920x1200
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd)
uuid=oneswitch@birkey.co
destination=${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$uuid

mode=devkit
monitor=1600x900
while [ $# -gt 0 ]; do
  case $1 in
    --headless) mode=headless ;;
    --monitor) monitor=${2:?--monitor needs a WxH value}; shift ;;
    -h | --help) sed -n '2,10p' "$0"; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done

compile_schemas() {
  local gcs

  if command -v glib-compile-schemas > /dev/null; then
    glib-compile-schemas "$1"
    return
  fi

  # NixOS ships it in a -dev output that is not on PATH.
  gcs=$(ls /nix/store/*glib-2*/bin/glib-compile-schemas 2> /dev/null | head -1)
  [ -n "$gcs" ] || { echo 'glib-compile-schemas not found' >&2; exit 1; }
  "$gcs" "$1"
}

# The dev shell and the real session both load the extension from the user
# directory, so publish the checkout there first.
rsync -a --delete "$repo/gnome/$uuid/" "$destination/"
compile_schemas "$destination/schemas"

# A private session bus keeps this shell from colliding with the running one
# ("org.gnome.Shell already exists on bus"); it still reads the real dconf, so
# favourites, settings and the enabled-extension list carry over unchanged.
if [ "$mode" = headless ]; then
  exec dbus-run-session -- gnome-shell --headless --wayland --virtual-monitor "$monitor"
fi
exec dbus-run-session -- gnome-shell --devkit

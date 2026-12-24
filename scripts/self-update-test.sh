#!/bin/sh
# Checks how install.sh brings itself up to date. Needs no Docker: the script updates
# itself before it looks for Docker, and a stub ends it there.
set -eu
cd "$(dirname "$0")/.."
ROOT=$PWD
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

fail () { echo "$1"; cat "$WORK/out"; exit 1; }
shows () { grep -qF -- "$1" "$WORK/out" || fail "output lacks: $1"; }
run_script () { (cd "$WORK/setup" && PATH="$WORK/bin:$PATH" sh install.sh > "$WORK/out" 2>&1) || true; }
present () { cp "$ROOT/install.sh" "$WORK/setup/install.sh"; chmod 640 "$WORK/setup/install.sh"; }
unchanged () { cmp -s "$ROOT/install.sh" "$WORK/setup/install.sh" || fail "script was changed: $1"; }

mkdir "$WORK/setup" "$WORK/source" "$WORK/bin"
export HUB_SOURCE="file://$WORK/source"
printf '#!/bin/sh\necho "docker stub reached"\nexit 1\n' > "$WORK/bin/docker"
chmod +x "$WORK/bin/docker"
sed 's/^  self_update$/  self_update; say "newer version"; docker/' "$ROOT/install.sh" > "$WORK/newer.sh"

echo "newer version"
present
cp "$WORK/newer.sh" "$WORK/source/install.sh"
run_script
shows "Skript auf die neueste Fassung aktualisiert."; shows "newer version"; shows "docker stub reached"
cmp -s "$WORK/newer.sh" "$WORK/setup/install.sh" || fail "script was not replaced"
[ "$(stat -c %a "$WORK/setup/install.sh")" = 640 ] || fail "file mode changed"
[ "$(ls "$WORK/setup")" = install.sh ] || fail "files left behind"

echo "same version"
run_script
if grep -q aktualisiert "$WORK/out"; then fail "updated without need"; fi
shows "newer version"

echo "switched off"
present
HUB_UPDATE=no run_script
unchanged "switched off"

echo "cut off, not a script, not reachable"
head -n 200 "$WORK/newer.sh" > "$WORK/source/install.sh"
run_script; shows "nicht abrufbar"; shows "Docker ist nicht erreichbar"; unchanged "cut off"
echo '<html>404</html>' > "$WORK/source/install.sh"
run_script; shows "nicht abrufbar"; unchanged "not a script"
rm "$WORK/source/install.sh"
run_script; shows "nicht abrufbar"; shows "Docker ist nicht erreichbar"; unchanged "not reachable"

echo "tracked by git"
cp "$WORK/newer.sh" "$WORK/source/install.sh"
git -C "$WORK/setup" init -q
git -C "$WORK/setup" add install.sh
run_script; unchanged "tracked by git"

echo "Self-update test passed"

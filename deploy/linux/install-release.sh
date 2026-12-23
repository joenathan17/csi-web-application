#!/usr/bin/env bash
set -euo pipefail
# Source archive must be reviewed/tested locally and transferred separately.
test "$(id -u)" = 0
release=${1:?Usage: install-release.sh release-name source-archive}
archive=$(realpath "${2:?Source archive is required}")
[[ "$release" =~ ^[0-9]+\.[0-9]+\.[0-9]+-[0-9TZ-]+$ ]]
[[ "$archive" == /opt/apps/csi/downloads/*.tar.gz ]]
target="/opt/apps/csi/releases/$release"
test ! -e "$target"
test -f /etc/apps/csi/app.env
runtime=/opt/apps/csi/runtime/current
export PATH="$runtime/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export npm_config_cache=/opt/apps/csi/build-cache/npm
python3 - "$archive" <<'PY'
import sys,tarfile
from pathlib import PurePosixPath
with tarfile.open(sys.argv[1]) as archive:
 for entry in archive:
  path=PurePosixPath(entry.name)
  if path.is_absolute() or '..' in path.parts or entry.issym() or entry.islnk() or not (entry.isfile() or entry.isdir()):raise SystemExit('Unsafe archive entry')
  if any(part in ['.git','.local','.tools','node_modules'] for part in path.parts) or (path.name.startswith('.env') and path.name!='.env.example'):raise SystemExit('Private/generated files cannot be deployed in the source archive')
PY
install -d -m 0750 -o csi -g csi "$target"
tar -xzf "$archive" --no-same-owner --no-same-permissions -C "$target"
chown -R csi:csi "$target"
cd "$target"
runuser -u csi -- env PATH="$PATH" npm ci --cache /opt/apps/csi/build-cache/npm --no-audit --no-fund
runuser -u csi -- env PATH="$PATH" npm_config_cache="$npm_config_cache" npm run check
runuser -u csi -- env PATH="$PATH" npm_config_cache="$npm_config_cache" npm run build
# Database tests use their own isolated role/database and generated schemas under non-root user csi.
install -m 0600 -o csi -g csi /etc/apps/csi/verify.env "$target/.env"
trap 'rm -rf -- "$target/.env" "$target/.local"' EXIT
runuser -u csi -- env PATH="$PATH" node --env-file=.env scripts/migrate.mjs
runuser -u csi -- env PATH="$PATH" npm_config_cache="$npm_config_cache" npm run test:db
rm -rf -- .env .local
trap - EXIT
node --env-file=/etc/apps/csi/migration.env scripts/migrate.mjs
node --env-file=/etc/apps/csi/app.env --env-file=/etc/apps/csi/migration.env scripts/create-user.mjs --credentials-file .local/first-login.txt
if test -f .local/first-login.txt; then
    test ! -e /etc/apps/csi/first-login.txt
    mv .local/first-login.txt /etc/apps/csi/first-login.txt
    chown root:root /etc/apps/csi/first-login.txt
    chmod 0600 /etc/apps/csi/first-login.txt
fi
rm -rf -- .local
chown -R root:csi "$target"
chmod -R o-rwx "$target"
# Publish only after build, unit/governance checks, and database tests pass.
if test -L /opt/apps/csi/app; then
    readlink -f /opt/apps/csi/app > /etc/apps/csi/previous-release
elif test -e /opt/apps/csi/app; then
    echo 'Existing app path is not a managed release link; inspect before replacing' >&2
    exit 1
fi
ln -s "$target" /opt/apps/csi/app.next
mv -Tf /opt/apps/csi/app.next /opt/apps/csi/app
install -m 0644 deploy/linux/csi.service /etc/systemd/system/csi.service
systemctl daemon-reload
systemctl enable csi.service
systemctl restart csi.service
printf 'CSI release installed: %s\n' "$release"

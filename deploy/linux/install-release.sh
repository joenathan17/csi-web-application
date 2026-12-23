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
# Build and tests run as csi-deploy, never as root or the service account. An older verify.env
# holds the production owner login, which must not reach that account.
if test "$(grep -c '^DATABASE_URL=' /etc/apps/csi/verify.env)" != 1 ||
    ! grep -q '^DATABASE_URL=postgresql://csi_verify_owner:' /etc/apps/csi/verify.env; then
    echo 'verify.env must use csi_verify_owner; run: python3 deploy/linux/upgrade-verify-role.py' >&2
    exit 1
fi
id csi-deploy >/dev/null 2>&1 || useradd --system --user-group --no-create-home --home-dir /opt/apps/csi/build-cache --shell /usr/sbin/nologin csi-deploy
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
work=$(mktemp -d)
chmod 0711 "$work"
stop_deploy() { pkill -KILL -u csi-deploy 2>/dev/null || true; }
trap 'stop_deploy; rm -rf -- "$work" "$target/.env" "$target/.local"' EXIT
install -d -m 0750 "$target"
tar -xzf "$archive" --no-same-owner --no-same-permissions -C "$target"
# Taken before any unprivileged code can change it: systemd loads this file as root.
install -m 0644 "$target/deploy/linux/csi.service" "$work/csi.service"
install -d /opt/apps/csi/build-cache/npm
chown -R csi-deploy:csi-deploy "$target" /opt/apps/csi/build-cache
cd "$target"
if ! runuser -u csi-deploy -- "$runtime/bin/node" --version >/dev/null; then
    echo 'csi-deploy cannot run the Node runtime from the release directory; check directory permissions' >&2
    exit 1
fi
as_deploy() { runuser -u csi-deploy -- env PATH="$PATH" npm_config_cache="$npm_config_cache" "$@"; }
as_deploy npm ci --cache /opt/apps/csi/build-cache/npm --no-audit --no-fund
as_deploy npm run check
as_deploy npm run build
# Database tests use their own isolated role/database and generated schemas.
install -m 0600 -o csi-deploy -g csi-deploy /etc/apps/csi/verify.env "$target/.env"
as_deploy node --env-file=.env scripts/migrate.mjs
as_deploy npm run test:db
# Freeze the release before production credentials are used: end leftover processes, remove write access.
stop_deploy
rm -rf -- .env .local
chown -R root:csi "$target"
chmod -R u-s,g-s,g-w,o-rwx "$target"
# Migration and account creation run unprivileged, reading the frozen release through the csi group.
private="$work/owner"
install -d -m 0700 -o csi-deploy -g csi-deploy "$private"
install -m 0400 -o csi-deploy -g csi-deploy /etc/apps/csi/app.env "$private/app.env"
install -m 0400 -o csi-deploy -g csi-deploy /etc/apps/csi/migration.env "$private/migration.env"
as_owner() { runuser -u csi-deploy -g csi -- env PATH="$PATH" "$@"; }
as_owner node --env-file="$private/migration.env" scripts/migrate.mjs
# The credentials file is written under the private directory, not the read-only release.
(cd "$private" && as_owner node --env-file=app.env --env-file=migration.env "$target/scripts/create-user.mjs" --credentials-file .local/first-login.txt)
if test -f "$private/.local/first-login.txt"; then
    test ! -L "$private/.local/first-login.txt"
    test ! -e /etc/apps/csi/first-login.txt
    install -m 0600 -o root -g root "$private/.local/first-login.txt" /etc/apps/csi/first-login.txt
fi
stop_deploy
rm -rf -- "$private"
# Publish only after build, unit/governance checks, and database tests pass.
if test -L /opt/apps/csi/app; then
    readlink -f /opt/apps/csi/app > /etc/apps/csi/previous-release
elif test -e /opt/apps/csi/app; then
    echo 'Existing app path is not a managed release link; inspect before replacing' >&2
    exit 1
fi
ln -s "$target" /opt/apps/csi/app.next
mv -Tf /opt/apps/csi/app.next /opt/apps/csi/app
install -m 0644 "$work/csi.service" /etc/systemd/system/csi.service
systemctl daemon-reload
systemctl enable csi.service
systemctl restart csi.service
printf 'CSI release installed: %s\n' "$release"

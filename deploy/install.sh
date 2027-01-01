#!/bin/bash
# Runs on the server, as root: installs the release it is given on standard input.
# It is the only thing GitHub's key can run, so the release is treated as untrusted:
# it can change the app, but nothing else on the server.
# deploy.sh installs this file. A release from GitHub can't replace it.
set -euo pipefail
umask 022
cd /
web=/var/www/basic-365/web/dist
bin=/usr/local/bin

exec 9> /run/basic365-install.lock
flock -w 300 9 || { echo "Another deployment is still running"; exit 1; }

work=$(mktemp -d /var/tmp/basic365.XXXXXX)
trap 'rm -rf "$work"' EXIT
chown basic365 "$work"
# Unpacked without root rights. Links could point at private files, so none are allowed.
head -c 100M | runuser -u basic365 -- tar -xzf - -C "$work" --no-same-permissions
if [ -n "$(find "$work" ! -type f ! -type d -print -quit)" ]; then
  echo "The release contains something other than files and folders"; exit 1
fi
for file in basic365 backup.sh dist/index.html dist/sw.js; do
  [ -s "$work/$file" ] || { echo "The release has no $file"; exit 1; }
done
chown -R root:root "$work"
find "$work" -type d -exec chmod 755 {} +
find "$work" -type f -exec chmod 644 {} +

echo "Backing up"
install -m 755 "$work/backup.sh" $bin/basic365-backup.new
mv $bin/basic365-backup.new $bin/basic365-backup
runuser -u basic365 -- $bin/basic365-backup

# index.html and sw.js go last, so nobody gets a page whose files aren't there yet.
# Old files in assets/ stay, for pages opened before the update.
mkdir -p $web
mkdir "$work/last"
mv "$work/dist/index.html" "$work/dist/sw.js" "$work/last/"
cp -R "$work/dist/." $web/

healthy() {
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    curl -sf -m 5 http://127.0.0.1:8365/api/v1/health && return 0
    sleep 1
  done
  return 1
}

echo "Switching over"
[ ! -f $bin/basic365 ] || cp -p $bin/basic365 $bin/basic365.old
install -m 755 "$work/basic365" $bin/basic365.new
mv $bin/basic365.new $bin/basic365
# A failed restart is handled by the health check, like a failed start.
systemctl restart basic365 || true
if ! healthy; then
  echo "The new version isn't answering"
  journalctl -u basic365 -n 20 --no-pager || true
  if [ -f $bin/basic365.old ]; then
    echo "Going back to the previous version"
    mv $bin/basic365.old $bin/basic365
    systemctl restart basic365 || true
    healthy || echo "The previous version isn't answering either"
  fi
  exit 1
fi

for file in index.html sw.js; do
  cp "$work/last/$file" $web/$file.new
  mv $web/$file.new $web/$file
done
echo
echo "Done"

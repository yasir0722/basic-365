#!/bin/sh
# Deploys from your own machine. GitHub does the same on every push to main, but
# only this also updates install.sh and backup.sh on the server.
# Usage: deploy/deploy.sh root@server
set -eu
server=${1:?Usage: deploy/deploy.sh root@server}
cd "$(dirname "$0")/.."

deploy/build.sh

echo "Updating the install and backup scripts"
COPYFILE_DISABLE=1 tar -cf - -C deploy install.sh backup.sh | ssh -o ConnectTimeout=20 "$server" '
  set -e
  new=$(mktemp -d)
  tar -xf - -C "$new" --no-same-owner
  for name in install backup; do
    install -m 755 "$new/$name.sh" /usr/local/bin/basic365-$name.new
    mv /usr/local/bin/basic365-$name.new /usr/local/bin/basic365-$name
  done
  rm -r "$new"'
echo "Sending the release"
ssh -o ConnectTimeout=20 -o ServerAliveInterval=15 "$server" /usr/local/bin/basic365-install < server/dist/release.tar.gz

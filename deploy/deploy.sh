#!/bin/sh
# Deploys from your own machine. GitHub does the same on every push to main, but
# only this also updates install.sh on the server.
# Usage: deploy/deploy.sh root@server
set -eu
server=${1:?Usage: deploy/deploy.sh root@server}
cd "$(dirname "$0")/.."

deploy/build.sh

echo "Updating the install script"
ssh -o ConnectTimeout=20 "$server" 'f=/usr/local/bin/basic365-install
  cat > $f.new && chmod 755 $f.new && mv $f.new $f' < deploy/install.sh
echo "Sending the release"
ssh -o ConnectTimeout=20 -o ServerAliveInterval=15 "$server" /usr/local/bin/basic365-install < server/dist/release.tar.gz

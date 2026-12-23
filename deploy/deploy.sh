#!/bin/sh
# Builds here and copies the result to the server, which is too small to build on.
# Usage: deploy/deploy.sh root@server
set -eu
umask 022   # nginx must be able to read what is built here
server=${1:?Usage: deploy/deploy.sh root@server}
cd "$(dirname "$0")/.."

# Everything goes through one connection: firewalls may block several in a row.
link=$(mktemp -d /tmp/basic365.XXXXXX)
options="-o ControlPath=$link/ssh -o ConnectTimeout=20 -o ServerAliveInterval=15"
trap 'ssh $options -O exit "$server" 2>/dev/null || true; rm -rf "$link"' EXIT
echo "Connecting"
ssh $options -o ControlMaster=yes -fN "$server"

echo "Building the app"
(cd web && npm ci --silent && npm run check && npm test && npm run build)
echo "Building the API"
mkdir -p server/dist
docker run --rm -v "$PWD/server":/src -v basic365-go-cache:/go -v basic365-go-build:/root/.cache/go-build -w /src \
  -e CGO_ENABLED=0 -e GOOS=linux -e GOARCH=amd64 golang:1.26-alpine \
  go build -trimpath -buildvcs=false -ldflags='-s -w' -o dist/basic365 .

echo "Copying"
scp -q $options server/dist/basic365 "$server":/usr/local/bin/basic365.new
scp -q $options deploy/backup.sh "$server":/usr/local/bin/basic365-backup.new
# Old files in assets/ stay, for pages opened before the update.
ssh $options "$server" mkdir -p /var/www/basic-365/web/dist
rsync -e "ssh $options" -rt --exclude=index.html --exclude=sw.js web/dist/ "$server":/var/www/basic-365/web/dist/

echo "Switching over"
ssh $options "$server" 'set -e
  chmod 755 /usr/local/bin/basic365.new /usr/local/bin/basic365-backup.new
  mv /usr/local/bin/basic365-backup.new /usr/local/bin/basic365-backup
  runuser -u basic365 -- /usr/local/bin/basic365-backup
  mv /usr/local/bin/basic365.new /usr/local/bin/basic365
  systemctl restart basic365
  for i in 1 2 3 4 5 6 7 8 9 10; do
    curl -sf http://127.0.0.1:8365/api/v1/health && exit 0
    sleep 1
  done
  journalctl -u basic365 -n 20 --no-pager
  exit 1'
rsync -e "ssh $options" -t web/dist/index.html web/dist/sw.js "$server":/var/www/basic-365/web/dist/
echo "Done"

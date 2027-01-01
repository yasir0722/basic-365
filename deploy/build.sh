#!/bin/sh
# Checks, tests and builds the app, builds the API, and packs both into
# server/dist/release.tar.gz. Needs Node and Docker. Used by deploy.sh and GitHub.
set -eu
umask 022   # nginx must be able to read what is built here
cd "$(dirname "$0")/.."

echo "Building the app"
(cd web && npm ci --silent && npm run check && npm test && npm run build)

echo "Building the API"
mkdir -p server/dist
docker run --rm -v "$PWD/server":/src -v basic365-go-cache:/go -v basic365-go-build:/root/.cache/go-build -w /src \
  -e CGO_ENABLED=0 -e GOOS=linux -e GOARCH=amd64 golang:1.26-alpine \
  go build -trimpath -buildvcs=false -ldflags='-s -w' -o dist/basic365 .

# backup.sh is only for servers whose install.sh is older than January 2027.
# The settings keep macOS from adding its own extra files and attributes.
COPYFILE_DISABLE=1 tar --format ustar -czf server/dist/release.tar.gz \
  -C server/dist basic365 -C ../../deploy backup.sh -C ../web dist
echo "Packed server/dist/release.tar.gz"

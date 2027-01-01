#!/bin/sh
# Tries install.sh in a throwaway Ubuntu container, with releases good and bad.
# Needs Docker. The service, its health check and the database are stand-ins.
set -eu
cd "$(dirname "$0")"
docker run --rm -i -v "$PWD":/deploy:ro ubuntu:24.04 bash -s <<'TEST'
set -euo pipefail
useradd --system --no-create-home basic365
bin=/usr/local/bin web=/var/www/basic-365/web/dist
fake() { printf '#!/bin/bash\n%s\n' "$2" > "$bin/$1"; chmod 755 "$bin/$1"; }
fake systemctl 'echo "$@" >> /tmp/systemctl'
fake sleep ''
fake curl '! grep -q broken /usr/local/bin/basic365'
fake basic365-backup 'id -un > /tmp/backup-ran; echo ours > /dev/null'
chmod 1777 /tmp
echo secret > /root/secret; chmod 600 /root/secret

failed=0
check() { if "${@:2}"; then echo "ok    $1"; else echo "FAIL  $1"; failed=1; fi; }
release() { rm -rf /r; mkdir -p /r/dist/assets; echo "$1" > /r/basic365; echo "$1" > /r/dist/index.html; echo sw > /r/dist/sw.js; echo js > /r/dist/assets/a.js; }
pack() { tar -czf /r.tgz -C /r .; }
deploy() { bash /deploy/install.sh < /r.tgz > /tmp/out 2>&1; }
refused() { ! deploy; }
live() { grep -qx "$1" $web/index.html && grep -qx "$1" $bin/basic365; }
clean() { [ -z "$(ls -A /var/tmp)" ]; }

release one; pack
check 'installs a release' deploy
check 'the app and API are live' live one
check 'the backup ran without root rights' grep -qx basic365 /tmp/backup-ran
check 'everything live belongs to root' test -z "$(find $web $bin/basic365 ! -user root)"
check 'nginx can read the app' test "$(stat -c %a $web/index.html $web/assets/a.js | sort -u)" = 644

release two; echo 'touch /tmp/owned' > /r/backup.sh; pack
before=$(cat $bin/basic365-backup)
check 'accepts a release that brings a backup script' deploy
check 'but never uses that script' test "$(cat $bin/basic365-backup)" = "$before"

release bad; ln -s /root/secret /r/dist/assets/leak.txt; pack
check 'refuses a symbolic link' refused
release bad; tar -cf /r.tar -C /r .; (cd /r && ln basic365 hard && tar -rf /r.tar --transform 's,^basic365$,/root/secret,RSh' basic365 hard); gzip -c /r.tar > /r.tgz
deploy || true
check 'a hard link leaks nothing' test -z "$(grep -rl secret $web || true)"
release bad; rm /r/dist/sw.js; pack
check 'refuses an incomplete release' refused
release bad; head -c 400M /dev/zero > /r/dist/big; pack
check 'refuses a small file that unpacks into a huge one' refused
head -c 5000 /r.tgz > /r2 && mv /r2 /r.tgz
check 'refuses a damaged release' refused
release two; pack; deploy

# The app's user keeps trying to swap a file for a link while a release is unpacked.
release three; for i in $(seq 300); do echo x > /r/dist/assets/f$i.js; done; pack
cat > /tmp/swap.sh <<'SWAP'
while :; do for f in /var/tmp/basic365.*/dist/assets/a.js; do ln -sf /root/secret "$f"; done; done
SWAP
runuser -u basic365 -- bash /tmp/swap.sh 2> /dev/null & swapper=$!
for _ in 1 2 3 4 5; do deploy || true; done
pkill -u basic365 || true; wait $swapper 2> /dev/null || true
check 'the app cannot tamper with a release' live three
check 'no private file reaches the website' test -z "$(grep -rl secret $web || true)$(find $web -type l)"

release broken; pack
check 'reports a release that does not answer' refused
check 'goes back to the previous API' grep -qx three $bin/basic365
check 'keeps the previous app' grep -qx three $web/index.html
check 'shows no server logs' test -z "$(grep -i 'panic\|error' /tmp/out || true)"
check 'leaves no files behind' clean

# The real backup script, with little disk space left.
fake df 'printf "h\n/dev/x 1 1 1000 99%% /\n"'
mkdir -p /var/backups/basic365
check 'makes no backup when the disk is nearly full' bash -c '! bash /deploy/backup.sh 2> /dev/null && [ -z "$(ls /var/backups/basic365)" ]'
exit $failed
TEST

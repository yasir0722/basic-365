#!/bin/sh
# Daily database backup, run by cron as the basic365 user. Keeps 14 days, which
# is also how long a deleted account can remain in backups.
set -eu
umask 077
dir=/var/backups/basic365
cd "$dir"   # find fails when started from a folder this user can't open
# A full disk would stop the database, and every other site on the server.
if [ "$(df -Pk . | awk 'NR == 2 { print $4 }')" -lt 1048576 ]; then
  echo "Less than 1 GB of disk space is left, so no backup was made" >&2; exit 1
fi
file=$dir/basic365-$(date -u +%Y%m%d-%H%M%S).dump
trap 'rm -f "$file.part"' EXIT
pg_dump --format=custom --file="$file.part" basic365
pg_restore --list "$file.part" > /dev/null   # readable from start to end?
mv "$file.part" "$file"
# Only reached when today's backup worked, so old ones outlive a failure.
find "$dir" -name 'basic365-*.dump' -mtime +13 -delete

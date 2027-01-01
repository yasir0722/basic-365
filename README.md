# Basic 365

A lightweight, local-first activity tracker. It works offline and needs no account.
An optional account backs everything up and syncs it between devices.
The full specification is in [docs/SPEC.md](docs/SPEC.md).

## Layout

| Path | What it is |
|---|---|
| `web/` | Svelte 5 + Tailwind PWA. Data lives in IndexedDB. |
| `server/` | Go API for accounts, sync and push reminders. Data lives in PostgreSQL. |
| `compose.yaml` | Runs the API and its database. |
| `deploy/` | Production setup: nginx, systemd, PostgreSQL settings, backups and the deploy script. |

## Develop

```bash
cd web
npm install
npm run dev      # http://localhost:5173
npm test         # unit tests
npm run check    # types
npm run build    # production build in web/dist, including the service worker
```

The service worker only runs in production builds: use `npm run build && npm run preview` to try offline mode.

The app runs without the server. For accounts and sync, start the API and its database with Docker:

```bash
cp .env.example .env         # then set POSTGRES_PASSWORD
docker compose up -d --build # 127.0.0.1:8365, which the dev server passes /api to
```

Server tests need a database they can write to, and are skipped without one:

```bash
cd server
TEST_DATABASE_URL=postgres://user:password@localhost:5432/test go test ./...
```

### Google sign-in

Hidden until `BASIC365_GOOGLE_CLIENT_ID` and `BASIC365_GOOGLE_CLIENT_SECRET` are set. [.env.example](.env.example) explains how. `BASIC365_ORIGIN` must match the address people open.

## Deploy

Production runs without Docker: nginx serves the app, systemd runs the API, and PostgreSQL 16 listens on a local socket only. The server is small, so everything is built on your own machine (needs Node and Docker).

First time, on the server as root, in `/var/www/basic-365`:

```bash
apt install postgresql
cp deploy/postgresql.conf /etc/postgresql/16/main/conf.d/basic365.conf && systemctl restart postgresql
useradd --system --home-dir /nonexistent --shell /usr/sbin/nologin basic365
runuser -u postgres -- createuser basic365
runuser -u postgres -- createdb -O basic365 basic365
cp deploy/basic365.service /etc/systemd/system/ && systemctl daemon-reload && systemctl enable basic365
install -m 755 deploy/backup.sh /usr/local/bin/basic365-backup
install -d -o basic365 -m 700 /var/backups/basic365
install -m 644 deploy/backup.cron /etc/cron.d/basic365-backup
```

Then, and for every update, on your own machine:

```bash
deploy/deploy.sh root@server
```

Finally, once, on the server:

```bash
cp deploy/nginx.conf /etc/nginx/sites-available/basic365.yasirazm.my
ln -s /etc/nginx/sites-available/basic365.yasirazm.my /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
certbot --nginx -d basic365.yasirazm.my --redirect
```

### Automatic deployment

`.github/workflows/deploy.yml` tests every push and pull request. When `main` passes, it sends the built release to the server, where `deploy/install.sh` backs up the database, installs it and checks that it answers. If it doesn't, the previous API comes back. Database changes aren't undone, so restore the backup if one caused the problem.

GitHub's key can only run that install script. Set it up once, on your own machine, after running `deploy/deploy.sh` at least once:

```bash
ssh-keygen -t ed25519 -N "" -C "github-actions basic-365" -f ~/.ssh/basic365_deploy
echo "restrict,command=\"/usr/local/bin/basic365-install\" $(cat ~/.ssh/basic365_deploy.pub)" | ssh root@server '{ echo; cat; } >> ~/.ssh/authorized_keys'
gh secret set DEPLOY_SSH_KEY < ~/.ssh/basic365_deploy
ssh-keygen -F server | grep -v '^#' | gh secret set DEPLOY_KNOWN_HOSTS
gh secret set DEPLOY_HOST --body server
```

Once a deployment has worked, delete `~/.ssh/basic365_deploy`. To cut GitHub off, remove its line from `/root/.ssh/authorized_keys`.

Run `deploy/deploy.sh` yourself after changing `deploy/install.sh` or `deploy/backup.sh`, because GitHub can't replace them. Changes to the nginx, systemd, PostgreSQL and cron files are also copied by hand.

Secrets such as the Google keys go in `/etc/basic365.env`, owned by root with mode 600.

### Backups

A dump is made every night and before every deployment, and kept for 14 days in `/var/backups/basic365`. They are on the same server, so copy them elsewhere too. To check one, restore it beside the real database:

```bash
runuser -u postgres -- createdb restore_test
runuser -u postgres -- pg_restore --exit-on-error -d restore_test < /var/backups/basic365/FILE.dump
runuser -u postgres -- psql -c 'select count(*) from users' restore_test
runuser -u postgres -- dropdb restore_test
```

## How sync works

- The app always reads and writes IndexedDB. When signed in, each change also goes into an outbox, with the version it was based on.
- The server keeps each row as JSON with a revision number, and checks its shape and owner. It accepts a change only if it was based on the latest revision. Sending the same change twice is harmless.
- Otherwise the app fetches the newer version and merges. Different fields are combined. If both sides changed the same thing, the newer one is used and the other is kept until the user chooses, under Settings → Account.
- An account can hold 50 MB and all accounts together 400 MB (`server/sync.go`), because 15 or so backups must fit on the disk too. Raise them with the disk.
- Fields the server doesn't know are dropped.
- Adding a table or field? Update `web/src/lib/types.ts` **and** `server/validate.go`, and deploy the server first.
- The schedule and reminder rules exist twice, in `web/src/lib/{schedule,reminders}.ts` and `server/reminders.go`. Change them together.

## Data rules worth knowing

- **Completed** is never stored. It means a record exists for that day. Only *missed* and *skipped* are saved.
- Changing a schedule closes the old one and starts a new one today, so past days don't change.
- Deleting sets `deletedAt`, so the deletion reaches other devices.
- Each value keeps the unit it was recorded with.
- The heatmap counts scheduled activities only. Days with nothing scheduled are neutral, not 0%.
- Hijri dates come from JAKIM's e-Solat service, stored in `web/src/lib/hijri-months.json`. Later dates are estimated and labelled so. When JAKIM publishes or corrects a year, run `node scripts/update-hijri.mjs 2028` in `web/` and rebuild.
- Carrying a wishlist item forward adds a year to it, never a copy. Spending counts in the year of purchase.
- Without an account, reminders need the app open, at least in the background. With one, the server also sends them as push notifications. Notification settings are per device and aren't exported.
- Goal progress is never stored. It's calculated from records, so one record can count towards several goals.
- Weekly targets count records in a Monday–Sunday week and don't affect the daily completion percentage.

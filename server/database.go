package main

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Each entry runs once, in order. Add new ones at the end; never edit old ones.
var migrations = []string{
	`create table users (
		id            uuid primary key default gen_random_uuid(),
		email         text not null unique,
		password_hash text,
		google_sub    text unique,
		rev           bigint not null default 0,
		bytes         bigint not null default 0,
		created_at    timestamptz not null default now()
	);

	create table sessions (
		token_hash bytea primary key,
		user_id    uuid not null references users on delete cascade,
		created_at timestamptz not null default now(),
		used_at    timestamptz not null default now()
	);
	create index on sessions (user_id);

	-- One row for each thing the app stores, kept as the app wrote it. rev
	-- increases with every accepted change and is unique within an account.
	create table rows (
		user_id uuid not null references users on delete cascade,
		tbl     text not null,
		id      text not null,
		rev     bigint not null,
		data    jsonb not null,
		primary key (user_id, tbl, id)
	);
	create unique index on rows (user_id, rev);
	create index rows_by_date on rows (user_id, (data->>'date')) where tbl in ('records', 'statuses');

	-- Belongs to a session, so signing out also stops notifications.
	create table push_subscriptions (
		session  bytea primary key references sessions on delete cascade,
		user_id  uuid not null references users on delete cascade,
		endpoint text not null unique,
		p256dh   text not null,
		auth     text not null,
		timezone text not null,
		check_in text
	);
	create table push_sent (
		session bytea not null references push_subscriptions on delete cascade,
		key     text not null,
		sent_at timestamptz not null default now(),
		primary key (session, key)
	);
	create table settings (key text primary key, value text not null);`,
}

// keep stores a secret the first time, and returns the stored one from then on.
func keep(ctx context.Context, db *pgxpool.Pool, key, fresh string) (stored string, err error) {
	err = db.QueryRow(ctx, `insert into settings values ($1, $2)
		on conflict (key) do update set key = excluded.key returning value`, key, fresh).Scan(&stored)
	return stored, err
}

func migrate(ctx context.Context, db *pgxpool.Pool) error {
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		// Two servers starting together must not both apply the same step.
		if _, err := tx.Exec(ctx, `select pg_advisory_xact_lock(365365)`); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `create table if not exists migrations (version int primary key)`); err != nil {
			return err
		}
		var done int
		if err := tx.QueryRow(ctx, `select coalesce(max(version), 0) from migrations`).Scan(&done); err != nil {
			return err
		}
		for i := done; i < len(migrations); i++ {
			if _, err := tx.Exec(ctx, migrations[i]); err != nil {
				return fmt.Errorf("migration %d: %w", i+1, err)
			}
			if _, err := tx.Exec(ctx, `insert into migrations values ($1)`, i+1); err != nil {
				return err
			}
		}
		return nil
	})
}

package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"
)

const (
	maxPush      = 4 << 20   // one request
	maxRow       = 1 << 20   // one row, which may hold a photo
	maxAccount   = 200 << 20 // everything in an account
	maxPushRows  = 500
	pullRows     = 500
	pullBytes    = 2 << 20
	statusOK     = "ok"
	statusStale  = "stale"   // someone else changed it first: pull, merge, push again
	statusBad    = "invalid" // will never be accepted as it is
	statusNoRoom = "full"
)

type change struct {
	Table string `json:"table"`
	ID    string `json:"id"`
	// The revision this change was made on top of; 0 when the row is new.
	Base int64           `json:"base"`
	Row  json.RawMessage `json:"row"`
}

type result struct {
	Status string `json:"status"`
	Rev    int64  `json:"rev,omitempty"`
}

// pushChanges accepts each change made on top of the current revision. Sending
// the same change twice is harmless: the second time it is already in place.
func (s *server) pushChanges(w http.ResponseWriter, r *http.Request, current session) error {
	var in struct {
		Changes []change `json:"changes"`
	}
	if err := readJSON(w, r, maxPush, &in); err != nil {
		return err
	}
	if len(in.Changes) > maxPushRows {
		return problem{http.StatusRequestEntityTooLarge, "too_large", "That is too much data at once."}
	}
	ctx := r.Context()
	results := make([]result, len(in.Changes))
	var before, rev, bytes int64
	err := pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		// The lock puts an account's changes in a single order, so a reader
		// never sees a revision before an earlier one.
		if err := tx.QueryRow(ctx, `select rev, bytes from users where id = $1 for update`, current.user.ID).Scan(&rev, &bytes); err != nil {
			return err
		}
		before = rev
		for i, c := range in.Changes {
			row, invalid := validate(c.Table, c.ID, c.Row)
			if len(c.Row) > maxRow || invalid != nil {
				results[i].Status = statusBad
				continue
			}
			var have, size int64
			var same bool
			err := tx.QueryRow(ctx, `select rev, octet_length(data::text), data = $4::jsonb
				from rows where user_id = $1 and tbl = $2 and id = $3`,
				current.user.ID, c.Table, c.ID, row).Scan(&have, &size, &same)
			if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
			switch {
			case same:
				results[i] = result{statusOK, have}
				continue
			case have != c.Base:
				results[i].Status = statusStale
				continue
			}
			grown := bytes - size + int64(len(row))
			if grown > maxAccount && grown > bytes {
				results[i].Status = statusNoRoom
				continue
			}
			rev++
			var stored int64
			err = tx.QueryRow(ctx, `insert into rows (user_id, tbl, id, rev, data) values ($1, $2, $3, $4, $5::jsonb)
				on conflict (user_id, tbl, id) do update set rev = excluded.rev, data = excluded.data
				returning octet_length(data::text)`,
				current.user.ID, c.Table, c.ID, rev, row).Scan(&stored)
			if err != nil {
				return err
			}
			bytes += stored - size
			results[i] = result{statusOK, rev}
		}
		_, err := tx.Exec(ctx, `update users set rev = $2, bytes = $3 where id = $1`, current.user.ID, rev, bytes)
		return err
	})
	if err != nil {
		return err
	}
	// A device that had seen everything up to `before` can skip to `rev`.
	writeJSON(w, http.StatusOK, map[string]any{"results": results, "before": before, "rev": rev})
	return nil
}

type pulled struct {
	Table string          `json:"table"`
	ID    string          `json:"id"`
	Rev   int64           `json:"rev"`
	Row   json.RawMessage `json:"row"`
}

func (s *server) pull(w http.ResponseWriter, r *http.Request, current session) error {
	cursor, err := strconv.ParseInt(r.URL.Query().Get("cursor"), 10, 64)
	if err != nil || cursor < 0 {
		return problem{http.StatusBadRequest, "bad_request", "The cursor is not valid."}
	}
	ctx := r.Context()
	var rev int64
	// A restored table gets a new number. Devices then know that the server may
	// lack what they sent, and offer everything again.
	var copyID string
	if err := s.db.QueryRow(ctx, `select rev, (select oid from pg_database where datname = current_database())::text
		|| '-' || 'rows'::regclass::oid::text from users where id = $1`, current.user.ID).Scan(&rev, &copyID); err != nil {
		return err
	}
	if cursor > rev {
		// The server was restored from an older backup. The device must start over.
		return problem{http.StatusConflict, "cursor_ahead", "This device is ahead of the server."}
	}
	rows, err := s.db.Query(ctx, `select tbl, id, rev, data from rows
		where user_id = $1 and rev > $2 order by rev limit $3`, current.user.ID, cursor, pullRows+1)
	if err != nil {
		return err
	}
	defer rows.Close()
	page, size, more := []pulled{}, 0, false
	for rows.Next() {
		var p pulled
		if err := rows.Scan(&p.Table, &p.ID, &p.Rev, &p.Row); err != nil {
			return err
		}
		size += len(p.Row)
		if len(page) == pullRows || (len(page) > 0 && size > pullBytes) {
			more = true
			break
		}
		page = append(page, p)
		cursor = p.Rev
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]any{"rows": page, "cursor": cursor, "more": more, "server": copyID})
	return nil
}

func (s *server) syncStatus(w http.ResponseWriter, r *http.Request, current session) error {
	var rev, count int64
	err := s.db.QueryRow(r.Context(), `select rev, (select count(*) from rows where user_id = u.id) from users u where id = $1`,
		current.user.ID).Scan(&rev, &count)
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]int64{"rev": rev, "rows": count})
	return nil
}

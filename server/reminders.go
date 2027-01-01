package main

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Reminders for devices where the app is closed. The rules match schedule.ts
// and reminders.ts in the app; change them together.

// Later than this, a reminder is no longer worth sending.
const reminderGrace = 10 * time.Minute

type notification struct {
	Title string `json:"title"`
	Body  string `json:"body"`
	// The same as the app's reminder key, so the device shows only one.
	Tag  string `json:"tag"`
	Path string `json:"path"`
}

type subscription struct {
	session                []byte
	userID                 string
	endpoint, p256dh, auth string
	timezone               string
	checkIn                *string
}

type pusher struct {
	publicKey string
	// Returns the push service's HTTP status.
	send func(ctx context.Context, to subscription, message []byte) (int, error)
}

func newPusher(ctx context.Context, db *pgxpool.Pool, origin string) (pusher, error) {
	// Browsers tie a subscription to this key pair, so it is made once and kept.
	private, public, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		return pusher{}, err
	}
	var stored string
	err = db.QueryRow(ctx, `insert into settings values ('vapid', $1)
		on conflict (key) do update set key = excluded.key returning value`, private+" "+public).Scan(&stored)
	if err != nil {
		return pusher{}, err
	}
	private, public, _ = strings.Cut(stored, " ")
	client := &http.Client{
		Timeout:       10 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	return pusher{publicKey: public, send: func(ctx context.Context, to subscription, message []byte) (int, error) {
		res, err := webpush.SendNotificationWithContext(ctx, message,
			&webpush.Subscription{Endpoint: to.endpoint, Keys: webpush.Keys{P256dh: to.p256dh, Auth: to.auth}},
			&webpush.Options{
				HTTPClient: client, Subscriber: origin, VAPIDPublicKey: public, VAPIDPrivateKey: private,
				TTL: int(reminderGrace.Seconds()), Urgency: webpush.UrgencyHigh,
			})
		if err != nil {
			return 0, err
		}
		defer res.Body.Close()
		io.Copy(io.Discard, io.LimitReader(res.Body, 4096))
		return res.StatusCode, nil
	}}, nil
}

// The server connects to these addresses, so only real push services will do.
func isPushService(endpoint string) bool {
	u, err := url.Parse(endpoint)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Port() != "" || len(endpoint) > 2000 {
		return false
	}
	host := u.Hostname()
	return host == "fcm.googleapis.com" || slices.ContainsFunc(
		[]string{".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"},
		func(suffix string) bool { return strings.HasSuffix(host, suffix) })
}

func (s *server) subscribe(w http.ResponseWriter, r *http.Request, current session) error {
	var in struct {
		Endpoint string `json:"endpoint"`
		Keys     struct {
			P256dh string `json:"p256dh"`
			Auth   string `json:"auth"`
		} `json:"keys"`
		Timezone string  `json:"timezone"`
		CheckIn  *string `json:"checkIn"`
	}
	if err := readJSON(w, r, 8192, &in); err != nil {
		return err
	}
	_, zoneErr := time.LoadLocation(in.Timezone)
	if !isPushService(in.Endpoint) || in.Keys.P256dh == "" || in.Keys.Auth == "" ||
		in.Timezone == "" || in.Timezone == "Local" || zoneErr != nil || (in.CheckIn != nil && !clock(*in.CheckIn)) {
		return problem{http.StatusBadRequest, "bad_subscription", "Notifications can’t be set up in this browser."}
	}
	err := pgx.BeginFunc(r.Context(), s.db, func(tx pgx.Tx) error {
		// The same browser may have signed in again since.
		if _, err := tx.Exec(r.Context(), `delete from push_subscriptions where endpoint = $1 and session <> $2`, in.Endpoint, current.hash); err != nil {
			return err
		}
		_, err := tx.Exec(r.Context(), `insert into push_subscriptions values ($1, $2, $3, $4, $5, $6, $7)
			on conflict (session) do update set endpoint = excluded.endpoint, p256dh = excluded.p256dh,
				auth = excluded.auth, timezone = excluded.timezone, check_in = excluded.check_in`,
			current.hash, current.user.ID, in.Endpoint, in.Keys.P256dh, in.Keys.Auth, in.Timezone, in.CheckIn)
		return err
	})
	if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (s *server) unsubscribe(w http.ResponseWriter, r *http.Request, current session) error {
	if _, err := s.db.Exec(r.Context(), `delete from push_subscriptions where session = $1`, current.hash); err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (s *server) runJobs(ctx context.Context) {
	remind := time.NewTicker(20 * time.Second)
	tidy := time.NewTicker(time.Hour)
	defer remind.Stop()
	defer tidy.Stop()
	for {
		var err error
		select {
		case <-ctx.Done():
			return
		case now := <-remind.C:
			err = s.sendReminders(ctx, now)
		case <-tidy.C:
			s.limits.sweep()
			_, err = s.db.Exec(ctx, `delete from sessions where used_at < $1`, time.Now().Add(-sessionLife))
			if err == nil {
				_, err = s.db.Exec(ctx, `delete from push_sent where sent_at < now() - interval '3 days'`)
			}
		}
		if err != nil && ctx.Err() == nil {
			slog.Error("background job", "error", err)
		}
	}
}

type activityRow struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	Archived     bool   `json:"archived"`
	RemindBefore *int   `json:"remindBefore"`
	Jumaat       *bool  `json:"jumaat"` // false when Zohor stays Zohor on Fridays
}
type scheduleRow struct {
	ID         string  `json:"id"`
	CreatedAt  string  `json:"createdAt"`
	ActivityID string  `json:"activityId"`
	Kind       string  `json:"kind"`
	Days       []int   `json:"days"`
	Time       *string `json:"time"`
	StartsOn   string  `json:"startsOn"`
	EndsOn     *string `json:"endsOn"`
}

// plan is what one account has to do on a few dates.
type plan struct {
	activities []activityRow
	schedules  map[string][]scheduleRow
	settled    map[string]bool // "activity:date" that is recorded, missed or skipped
}

// newer says which of two schedules counts. Two devices can start one on the same
// day; the one made last wins, as in the app.
func (sc scheduleRow) newer(than *scheduleRow) bool {
	return cmp.Or(cmp.Compare(sc.StartsOn, than.StartsOn), cmp.Compare(sc.CreatedAt, than.CreatedAt), cmp.Compare(sc.ID, than.ID)) > 0
}

func (p plan) open(a activityRow, day string) *scheduleRow {
	var found *scheduleRow
	for i, sc := range p.schedules[a.ID] {
		if sc.StartsOn > day || (sc.EndsOn != nil && *sc.EndsOn < day) {
			continue
		}
		// Archiving closes every schedule; this one came from another device meanwhile.
		if a.Archived && sc.EndsOn == nil {
			continue
		}
		if found == nil || sc.newer(found) {
			found = &p.schedules[a.ID][i]
		}
	}
	if found == nil || p.settled[a.ID+":"+day] {
		return nil
	}
	t, _ := time.Parse(time.DateOnly, day)
	weekday := (int(t.Weekday())+6)%7 + 1
	if found.Kind == "daily" || (found.Kind == "weekdays" && slices.Contains(found.Days, weekday)) {
		return found
	}
	return nil
}

// nameOn is what an activity is called on a date: on Fridays, Zohor is Jumaat.
// The app's nameOn does the same.
func nameOn(a activityRow, day string) string {
	t, err := time.Parse(time.DateOnly, day)
	prayer := strings.ToLower(strings.TrimSpace(a.Name))
	if err == nil && t.Weekday() == time.Friday && (a.Jumaat == nil || *a.Jumaat) && (prayer == "zohor" || prayer == "zuhur") {
		return "Jumaat"
	}
	return a.Name
}

// due lists what a device should be told at this moment.
func (p plan) due(sub subscription, now time.Time) []notification {
	zone, err := time.LoadLocation(sub.timezone)
	if err != nil {
		return nil
	}
	local := now.In(zone)
	ready := func(day, clock string, before int) bool {
		at, err := time.ParseInLocation("2006-01-02 15:04", day+" "+clock, zone)
		late := now.Sub(at.Add(-time.Duration(before) * time.Minute))
		return err == nil && late >= 0 && late < reminderGrace
	}
	var list []notification
	today := local.Format(time.DateOnly)
	open := 0
	for _, a := range p.activities {
		if p.open(a, today) != nil {
			open++
		}
		if a.RemindBefore == nil {
			continue
		}
		// Tomorrow too: a reminder may come before midnight.
		for i, day := range []string{today, local.AddDate(0, 0, 1).Format(time.DateOnly)} {
			sc := p.open(a, day)
			if sc == nil || sc.Time == nil || !ready(day, *sc.Time, *a.RemindBefore) {
				continue
			}
			path := "/"
			if i == 1 {
				path = "/day/" + day
			}
			list = append(list, notification{
				Title: nameOn(a, day), Body: "Scheduled for " + *sc.Time, Path: path,
				Tag: fmt.Sprintf("%s:%s:%s:%d", a.ID, day, *sc.Time, *a.RemindBefore),
			})
		}
	}
	if sub.checkIn != nil && open > 0 && ready(today, *sub.checkIn, 0) {
		body := fmt.Sprintf("%d activities are still open", open)
		if open == 1 {
			body = "1 activity is still open"
		}
		list = append(list, notification{
			Title: "How did today go?", Body: body, Path: "/", Tag: "check-in:" + today + ":" + *sub.checkIn,
		})
	}
	return list
}

func (s *server) planFor(ctx context.Context, userID string, now time.Time) (plan, error) {
	p := plan{schedules: map[string][]scheduleRow{}, settled: map[string]bool{}}
	// Three days around now cover today and tomorrow in every time zone.
	var days []string
	for d := -1; d <= 2; d++ {
		days = append(days, now.UTC().AddDate(0, 0, d).Format(time.DateOnly))
	}
	rows, err := s.db.Query(ctx, `
		select tbl, data from rows where user_id = $1 and tbl in ('activities', 'schedules') and data->>'deletedAt' is null
		union all
		select tbl, data from rows where user_id = $1 and tbl in ('records', 'statuses')
			and data->>'date' = any($2) and data->>'deletedAt' is null`, userID, days)
	if err != nil {
		return p, err
	}
	defer rows.Close()
	for rows.Next() {
		var table string
		var data []byte
		if err := rows.Scan(&table, &data); err != nil {
			return p, err
		}
		switch table {
		case "activities":
			var a activityRow
			err = json.Unmarshal(data, &a)
			p.activities = append(p.activities, a)
		case "schedules":
			var sc scheduleRow
			err = json.Unmarshal(data, &sc)
			p.schedules[sc.ActivityID] = append(p.schedules[sc.ActivityID], sc)
		default:
			var r struct{ ActivityID, Date string }
			err = json.Unmarshal(data, &r)
			p.settled[r.ActivityID+":"+r.Date] = true
		}
		if err != nil {
			return p, err
		}
	}
	return p, rows.Err()
}

func (s *server) sendReminders(ctx context.Context, now time.Time) error {
	rows, err := s.db.Query(ctx, `select session, user_id::text, endpoint, p256dh, auth, timezone, check_in from push_subscriptions order by user_id`)
	if err != nil {
		return err
	}
	subs, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (sub subscription, err error) {
		err = row.Scan(&sub.session, &sub.userID, &sub.endpoint, &sub.p256dh, &sub.auth, &sub.timezone, &sub.checkIn)
		return sub, err
	})
	if err != nil {
		return err
	}
	var work sync.WaitGroup
	slots := make(chan struct{}, 8)
	var failures []error
	var p plan
	for i, sub := range subs {
		if i == 0 || subs[i-1].userID != sub.userID {
			if p, err = s.planFor(ctx, sub.userID, now); err != nil {
				failures = append(failures, err)
				p = plan{}
			}
		}
		for _, n := range p.due(sub, now) {
			// Claimed before sending: a rare lost reminder beats a repeated one.
			tag, err := s.db.Exec(ctx, `insert into push_sent (session, key)
				select session, $2 from push_subscriptions where session = $1 on conflict do nothing`, sub.session, n.Tag)
			if err != nil {
				failures = append(failures, err)
				continue
			}
			if tag.RowsAffected() == 0 {
				continue
			}
			slots <- struct{}{}
			work.Go(func() {
				defer func() { <-slots }()
				s.deliver(ctx, sub, n)
			})
		}
	}
	work.Wait()
	return errors.Join(failures...)
}

func (s *server) deliver(ctx context.Context, sub subscription, n notification) {
	message, _ := json.Marshal(n)
	status, err := s.push.send(ctx, sub, message)
	if status == http.StatusNotFound || status == http.StatusGone {
		// The browser dropped this subscription.
		_, err = s.db.Exec(ctx, `delete from push_subscriptions where session = $1 and endpoint = $2`, sub.session, sub.endpoint)
	} else if err == nil && status >= 300 {
		err = fmt.Errorf("push service replied %d", status)
	}
	if err != nil {
		slog.Warn("push", "error", err)
	}
}

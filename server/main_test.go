package main

import (
	"bytes"
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

const goodPassword = "correct horse battery"

// newTestServer uses a real database: most of what matters here is in SQL.
func newTestServer(t *testing.T, change func(*config)) (*server, *httptest.Server) {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	web := httptest.NewUnstartedServer(nil)
	cfg := config{databaseURL: url, origin: "http://" + web.Listener.Addr().String()}
	if change != nil {
		change(&cfg)
	}
	s, err := newServer(t.Context(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	web.Config.Handler = s.routes()
	web.Start()
	t.Cleanup(func() { web.Close(); s.db.Close() })
	return s, web
}

type device struct {
	t    *testing.T
	base string
	http *http.Client
}

func newDevice(t *testing.T, web *httptest.Server) *device {
	jar, _ := cookiejar.New(nil)
	return &device{t, web.URL, &http.Client{Jar: jar}}
}

// call sends JSON and returns the status and the decoded reply.
func (d *device) call(method, path string, body any) (int, map[string]any) {
	d.t.Helper()
	encoded, _ := json.Marshal(body)
	req, _ := http.NewRequest(method, d.base+"/api/v1"+path, bytes.NewReader(encoded))
	req.Header.Set("Content-Type", "application/json")
	res, err := d.http.Do(req)
	if err != nil {
		d.t.Fatal(err)
	}
	defer res.Body.Close()
	reply := map[string]any{}
	if res.StatusCode != http.StatusNoContent {
		if err := json.NewDecoder(res.Body).Decode(&reply); err != nil {
			d.t.Fatalf("%s %s: %v", method, path, err)
		}
	}
	return res.StatusCode, reply
}

func (d *device) must(want int, method, path string, body any) map[string]any {
	d.t.Helper()
	status, reply := d.call(method, path, body)
	if status != want {
		d.t.Fatalf("%s %s = %d %v, want %d", method, path, status, reply, want)
	}
	return reply
}

var emails int

func newEmail() string {
	emails++
	return fmt.Sprintf("p%d-%d@example.com", time.Now().UnixNano(), emails)
}

func (d *device) join() string {
	d.t.Helper()
	email := newEmail()
	d.must(201, "POST", "/auth/register", credentials{email, goodPassword})
	return email
}

func TestAccounts(t *testing.T) {
	_, web := newTestServer(t, nil)
	a := newDevice(t, web)
	a.must(200, "GET", "/health", nil)
	a.must(404, "GET", "/unknown", nil)
	a.must(401, "GET", "/auth/me", nil)
	a.must(400, "POST", "/auth/register", credentials{newEmail(), "short"})
	a.must(400, "POST", "/auth/register", credentials{"Someone <a@b.co>", goodPassword})
	email := a.join()
	a.must(409, "POST", "/auth/register", credentials{strings.ToUpper(email), goodPassword})

	b := newDevice(t, web)
	b.must(401, "POST", "/auth/login", credentials{email, "not the password"})
	b.must(401, "POST", "/auth/login", credentials{newEmail(), goodPassword})
	b.must(200, "POST", "/auth/login", credentials{" " + strings.ToUpper(email), goodPassword})
	if me := b.must(200, "GET", "/auth/me", nil); me["email"] != email || me["hasPassword"] != true {
		t.Errorf("me = %v", me)
	}

	a.must(403, "POST", "/auth/password", map[string]string{"current": "wrong wrong wrong", "next": "another good one"})
	a.must(204, "POST", "/auth/password", map[string]string{"current": goodPassword, "next": "another good one"})
	a.must(200, "GET", "/auth/me", nil)
	b.must(401, "GET", "/auth/me", nil) // changing it signs other devices out

	b.must(200, "POST", "/auth/login", credentials{email, "another good one"})
	a.must(200, "POST", "/auth/logout-others", nil)
	b.must(401, "GET", "/auth/me", nil)
	a.must(204, "POST", "/auth/logout", nil)
	a.must(401, "GET", "/auth/me", nil)
}

func TestSessionCookieAndStorage(t *testing.T) {
	s, _ := newTestServer(t, func(c *config) { c.origin = "https://basic365.test" })
	body, _ := json.Marshal(credentials{newEmail(), goodPassword})
	rec := httptest.NewRecorder()
	s.routes().ServeHTTP(rec, httptest.NewRequest("POST", "/api/v1/auth/register", bytes.NewReader(body)))
	cookie := rec.Result().Cookies()[0]
	if !cookie.HttpOnly || !cookie.Secure || cookie.SameSite != http.SameSiteLaxMode || cookie.Name != "__Host-session" {
		t.Errorf("weak cookie: %v", cookie)
	}
	var stored int
	s.db.QueryRow(t.Context(), `select count(*) from sessions where token_hash = $1`, []byte(cookie.Value)).Scan(&stored)
	if stored != 0 {
		t.Error("the raw token is in the database")
	}
}

func TestRefusesOtherSites(t *testing.T) {
	_, web := newTestServer(t, nil)
	a := newDevice(t, web)
	a.join()
	req, _ := http.NewRequest("POST", web.URL+"/api/v1/auth/logout", nil)
	req.Header.Set("Origin", "https://evil.example")
	res, err := a.http.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusForbidden {
		t.Errorf("cross-site logout = %d", res.StatusCode)
	}
	a.must(200, "GET", "/auth/me", nil)
}

func TestLoginLimit(t *testing.T) {
	_, web := newTestServer(t, nil)
	email := newDevice(t, web).join()
	d := newDevice(t, web)
	for range 10 {
		d.must(401, "POST", "/auth/login", credentials{email, "wrong wrong wrong"})
	}
	d.must(429, "POST", "/auth/login", credentials{email, goodPassword})
}

func TestStrangersCannotLockOutTheOwner(t *testing.T) {
	_, web := newTestServer(t, func(c *config) { c.trustProxy = true })
	owner := newDevice(t, web)
	email := owner.join()
	owner.must(204, "POST", "/auth/logout", nil)
	guess := func(ip string) int {
		body, _ := json.Marshal(credentials{email, "wrong wrong wrong"})
		req, _ := http.NewRequest("POST", web.URL+"/api/v1/auth/login", bytes.NewReader(body))
		req.Header.Set("X-Forwarded-For", ip)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res.StatusCode
	}
	var work sync.WaitGroup
	for network := range 31 {
		work.Go(func() {
			for range 10 {
				guess(fmt.Sprintf("10.0.0.%d", network))
			}
		})
	}
	work.Wait()
	expect(t, guess("10.0.1.1"), "429") // guessing is still slowed down
	owner.must(200, "POST", "/auth/login", credentials{email, goodPassword})
	// The mark is for one account only, and has a limit of its own.
	other := newDevice(t, web)
	other.join()
	other.must(429, "POST", "/auth/login", credentials{email, "wrong wrong wrong"})
	for range 19 {
		owner.must(401, "POST", "/auth/login", credentials{email, "wrong wrong wrong"})
	}
	owner.must(429, "POST", "/auth/login", credentials{email, goodPassword})
}

func TestClientNetworks(t *testing.T) {
	s := &server{config: config{trustProxy: true}}
	at := func(ip string, bits int) string {
		r := httptest.NewRequest("GET", "/", nil)
		r.Header.Set("X-Forwarded-For", ip)
		return s.clientNetwork(r, bits)
	}
	expect(t, []string{at("1.2.3.4", 64), at("::ffff:1.2.3.4", 64), at("2001:db8:1:2:aaaa::1", 64), at("2001:db8:1:2:bbbb::2", 64), at("2001:db8:1:3::1", 48), at("nonsense", 64)},
		"[1.2.3.4 1.2.3.4 2001:db8:1:2:: 2001:db8:1:2:: 2001:db8:1:: 192.0.2.1]")
}

func TestDeleteAccount(t *testing.T) {
	s, web := newTestServer(t, nil)
	a := newDevice(t, web)
	email := a.join()
	a.push(newChange("a", "x", 0, nil))
	var id string
	s.db.QueryRow(t.Context(), `select id from users where email = $1`, email).Scan(&id)
	a.must(403, "DELETE", "/auth/me", credentials{Password: "wrong wrong wrong"})
	a.must(204, "DELETE", "/auth/me", credentials{Password: goodPassword})
	a.must(401, "GET", "/auth/me", nil)
	var left int
	if err := s.db.QueryRow(t.Context(), `select (select count(*) from rows where user_id = $1) + (select count(*) from sessions where user_id = $1)`, id).Scan(&left); err != nil || left != 0 {
		t.Errorf("%d rows left, %v", left, err)
	}
}

// newChange is a reflection, the smallest kind of row.
func newChange(id, text string, base int64, edit func(map[string]any)) map[string]any {
	row := map[string]any{
		"id": id, "createdAt": "2026-12-22T01:00:00.000Z", "updatedAt": "2026-12-22T01:00:00.000Z",
		"deletedAt": nil, "date": "2026-12-22", "text": text,
	}
	if edit != nil {
		edit(row)
	}
	return map[string]any{"table": "reflections", "id": id, "base": base, "row": row}
}

func (d *device) push(changes ...map[string]any) []string {
	d.t.Helper()
	reply := d.must(200, "POST", "/sync/push", map[string]any{"changes": changes})
	var out []string
	for _, r := range reply["results"].([]any) {
		r := r.(map[string]any)
		if rev, ok := r["rev"]; ok {
			out = append(out, fmt.Sprintf("%s %v", r["status"], rev))
		} else {
			out = append(out, r["status"].(string))
		}
	}
	return out
}

func expect(t *testing.T, got any, want string) {
	t.Helper()
	if fmt.Sprint(got) != want {
		t.Errorf("got %v, want %s", got, want)
	}
}

func TestSync(t *testing.T) {
	_, web := newTestServer(t, nil)
	a, b := newDevice(t, web), newDevice(t, web)
	email := a.join()
	b.must(200, "POST", "/auth/login", credentials{email, goodPassword})

	expect(t, a.push(newChange("a", "one", 0, nil), newChange("b", "two", 0, nil)), "[ok 1 ok 2]")
	expect(t, a.push(newChange("a", "one", 0, nil)), "[ok 1]") // a retry changes nothing
	expect(t, b.push(newChange("a", "mine", 0, nil)), "[stale]")
	expect(t, b.push(newChange("a", "mine", 1, nil), newChange("a", "again", 3, nil)), "[ok 3 ok 4]")
	expect(t, a.push(newChange("a", "late", 1, nil)), "[stale]")

	page := a.must(200, "GET", "/sync/pull?cursor=0", nil)
	rows := page["rows"].([]any)
	if len(rows) != 2 || page["cursor"] != 4.0 || page["more"] != false {
		t.Fatalf("pull = %v", page)
	}
	expect(t, rows[1].(map[string]any)["row"].(map[string]any)["text"], "again")
	expect(t, len(a.must(200, "GET", "/sync/pull?cursor=4", nil)["rows"].([]any)), "0")
	expect(t, a.must(200, "GET", "/sync/status", nil)["rows"], "2")
	a.must(409, "GET", "/sync/pull?cursor=99", nil)
	a.must(400, "GET", "/sync/pull?cursor=x", nil)

	stranger := newDevice(t, web)
	stranger.join()
	expect(t, len(stranger.must(200, "GET", "/sync/pull?cursor=0", nil)["rows"].([]any)), "0")
	expect(t, stranger.push(newChange("a", "theirs", 0, nil)), "[ok 1]")
}

func TestPushChecksRows(t *testing.T) {
	_, web := newTestServer(t, nil)
	a := newDevice(t, web)
	a.join()
	set := func(field string, v any) func(map[string]any) { return func(r map[string]any) { r[field] = v } }
	got := a.push(
		newChange("a", "x", 0, set("date", "2026-02-30")),
		newChange("a", "x", 0, set("text", 5)),
		newChange("a", "x", 0, set("id", "b")),
		newChange("a", "x", 0, set("text", "null \x00")),
		newChange("a", "x", 0, func(r map[string]any) { delete(r, "text") }),
		map[string]any{"table": "users", "id": "a", "row": map[string]any{"id": "a"}},
		newChange("good", "fine", 0, nil),
	)
	expect(t, got, "[invalid invalid invalid invalid invalid invalid ok 1]") // one bad row doesn't block the rest

	// Half an emoji, which JavaScript can produce and PostgreSQL refuses.
	raw := `{"changes":[{"table":"reflections","id":"e","base":0,"row":{"id":"e","createdAt":"2026-12-22T01:00:00Z","updatedAt":"2026-12-22T01:00:00Z","deletedAt":null,"date":"2026-12-22","text":"hi \ud83d"}}]}`
	res, err := a.http.Post(web.URL+"/api/v1/sync/push", "application/json", strings.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	expect(t, res.StatusCode, "200")
	expect(t, a.must(200, "GET", "/sync/status", nil)["rows"], "2")
}

func TestUnknownFieldsAreDropped(t *testing.T) {
	_, web := newTestServer(t, nil)
	a := newDevice(t, web)
	a.join()
	bomb := make([]float64, 20_000)
	for i := range bomb {
		bomb[i] = 1e300
	}
	record := newChange("r", "", 0, func(r map[string]any) {
		delete(r, "text")
		r["activityId"], r["at"], r["timezone"], r["tagIds"], r["note"] = "a", "2026-12-22T01:00:00Z", "UTC", []any{}, ""
		r["extra"] = bomb
		r["values"] = []any{map[string]any{"measureId": "m", "kind": "number", "unit": "", "value": 1.5, "extra": bomb}}
	})
	record["table"] = "records"
	expect(t, a.push(newChange("a", "x", 0, func(r map[string]any) { r["extra"] = bomb }), record), "[ok 1 ok 2]")
	rows := a.must(200, "GET", "/sync/pull?cursor=0", nil)["rows"].([]any)
	stored, _ := json.Marshal(rows)
	if len(stored) > 2000 || strings.Contains(string(stored), "extra") || !strings.Contains(string(stored), `"value":1.5`) {
		t.Errorf("stored %d bytes: %.300s", len(stored), stored)
	}
}

func TestPushLimits(t *testing.T) {
	s, web := newTestServer(t, nil)
	a := newDevice(t, web)
	a.join()
	send := func(body string) int {
		res, err := a.http.Post(web.URL+"/api/v1/sync/push", "application/json", strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res.StatusCode
	}
	expect(t, send(`{"changes":[`+strings.Repeat("{},", 1_300_000)+`{}]}`), "413")
	expect(t, send(`{"changes":5}`), "400")
	expect(t, send(`{"changes":null}`), "200")
	expect(t, send(`{}`), "200")
	expect(t, a.push(newChange("big", "", 0, func(r map[string]any) { r["extra"] = strings.Repeat("x", maxRow) })), "[invalid]")

	// A nearly full server: new accounts are stopped first, and nobody loses what is there.
	expect(t, a.push(newChange("a", "x", 0, nil)), "[ok 1]")
	var total int64
	s.db.QueryRow(t.Context(), `select sum(bytes) from users`).Scan(&total)
	s.maxTotal = total + 2000
	long := newChange("b", strings.Repeat("x", 500), 0, nil)
	expect(t, a.must(507, "POST", "/sync/push", map[string]any{"changes": []any{long}})["error"], "server_full")
	expect(t, a.push(newChange("a", "", 1, nil)), "[ok 2]") // making it smaller is fine
	s.db.Exec(t.Context(), `update users set created_at = now() - interval '8 days'`)
	expect(t, a.push(long), "[ok 3]")
	s.maxTotal = maxTotal

	id := a.must(200, "GET", "/auth/me", nil)["id"].(string)
	s.limits.spend("push "+id, maxHourly, maxHourly, time.Hour)
	a.must(429, "POST", "/sync/push", map[string]any{"changes": []any{long}})
}

func TestPushChecksMeals(t *testing.T) {
	_, web := newTestServer(t, nil)
	a := newDevice(t, web)
	a.join()
	meal := func(id string, time, text any) map[string]any {
		c := newChange(id, "", 0, func(r map[string]any) { r["time"], r["text"] = time, text })
		c["table"] = "meals"
		return c
	}
	got := a.push(meal("m1", "10:30", "Biskut"), meal("m2", nil, "Tea"), meal("m3", "25:00", "Tea"), meal("m4", nil, 5))
	if want := "[ok 1 ok 2 invalid invalid]"; fmt.Sprint(got) != want {
		t.Errorf("meals: got %v, want %s", got, want)
	}
	eaten := func(id string, calories any) map[string]any {
		c := meal(id, nil, "Tea")
		c["row"].(map[string]any)["calories"] = calories
		return c
	}
	target := func(base int, calories any) map[string]any {
		c := newChange("preferences", "", int64(base), func(r map[string]any) { r["calorieTarget"] = calories })
		c["table"] = "preferences"
		return c
	}
	expect(t, a.push(eaten("c1", 120), eaten("c2", nil), eaten("c3", -1), eaten("c4", 1.5), eaten("c5", "120")), "[ok 3 ok 4 invalid invalid invalid]")
	expect(t, a.push(target(0, 1800), target(5, nil), target(6, 0)), "[ok 5 ok 6 invalid]")
}

func TestPullPages(t *testing.T) {
	_, web := newTestServer(t, nil)
	a := newDevice(t, web)
	a.join()
	for start := range 3 {
		var batch []map[string]any
		for i := range 400 {
			batch = append(batch, newChange(fmt.Sprintf("%d-%d", start, i), "x", 0, nil))
		}
		a.push(batch...)
	}
	seen, cursor, pages := map[string]bool{}, 0.0, 0
	for more := true; more; pages++ {
		page := a.must(200, "GET", fmt.Sprintf("/sync/pull?cursor=%v", cursor), nil)
		for _, r := range page["rows"].([]any) {
			seen[r.(map[string]any)["id"].(string)] = true
		}
		cursor, more = page["cursor"].(float64), page["more"].(bool)
	}
	if len(seen) != 1200 || pages != 3 {
		t.Errorf("%d rows in %d pages", len(seen), pages)
	}
}

func TestSimultaneousPushes(t *testing.T) {
	_, web := newTestServer(t, nil)
	a := newDevice(t, web)
	a.join()
	done := make(chan int, 8)
	for n := range 8 {
		go func() {
			body, _ := json.Marshal(map[string]any{"changes": []any{newChange("same", fmt.Sprint(n), 0, nil), newChange(fmt.Sprint("own-", n), "x", 0, nil)}})
			res, err := a.http.Post(web.URL+"/api/v1/sync/push", "application/json", bytes.NewReader(body))
			if err != nil {
				done <- 0
				return
			}
			res.Body.Close()
			done <- res.StatusCode
		}()
	}
	for range 8 {
		expect(t, <-done, "200")
	}
	status := a.must(200, "GET", "/sync/status", nil)
	expect(t, status["rows"], "9") // exactly one device won the shared row
	expect(t, status["rev"], "9")
}

func TestReminders(t *testing.T) {
	s, web := newTestServer(t, nil)
	a := newDevice(t, web)
	a.join()
	meta := func(id string, more map[string]any) map[string]any {
		more["id"], more["createdAt"], more["updatedAt"], more["deletedAt"] = id, "2026-12-01T00:00:00Z", "2026-12-01T00:00:00Z", nil
		return more
	}
	row := func(table, id string, base int, r map[string]any) map[string]any {
		return map[string]any{"table": table, "id": id, "base": base, "row": meta(id, r)}
	}
	activity := func(name string, before any) map[string]any {
		return map[string]any{"name": name, "categoryId": "c", "archived": false, "measures": []any{}, "remindBefore": before}
	}
	schedule := func(id, kind, at string, days ...int) map[string]any {
		return map[string]any{"activityId": id, "kind": kind, "days": append([]int{}, days...), "target": 3, "time": at, "windowMinutes": 60, "startsOn": "2026-12-01", "endsOn": nil}
	}
	expect(t, a.push(
		row("activities", "jog", 0, activity("Jog", 10)), row("schedules", "s1", 0, schedule("jog", "daily", "08:00")),
		row("activities", "swim", 0, activity("Swim", 0)), row("schedules", "s2", 0, schedule("swim", "weekdays", "07:50", 1)), // Mondays
		row("activities", "early", 0, activity("Early", 30)), row("schedules", "s3", 0, schedule("early", "daily", "00:10")),
	), "[ok 1 ok 2 ok 3 ok 4 ok 5 ok 6]")

	sub := map[string]any{"endpoint": "https://fcm.googleapis.com/fcm/send/" + newEmail(), "keys": map[string]string{"p256dh": "k", "auth": "a"}, "timezone": "Asia/Kuala_Lumpur", "checkIn": "21:00"}
	a.must(204, "PUT", "/push/subscription", sub)
	for _, endpoint := range []string{"http://fcm.googleapis.com/x", "https://localhost/x", "https://169.254.169.254/", "https://fcm.googleapis.com.evil.example/", "https://fcm.googleapis.com@evil.example/"} {
		bad := map[string]any{"endpoint": endpoint, "keys": sub["keys"], "timezone": "UTC"}
		a.must(400, "PUT", "/push/subscription", bad)
	}

	var sent []string
	status := 201
	s.push.send = func(_ context.Context, to subscription, message []byte) (int, error) {
		if to.endpoint == sub["endpoint"] {
			var n notification
			json.Unmarshal(message, &n)
			sent = append(sent, n.Title+"|"+n.Body+"|"+n.Tag+"|"+n.Path)
		}
		return status, nil
	}
	at := func(clock string) []string {
		t.Helper()
		zone, _ := time.LoadLocation("Asia/Kuala_Lumpur")
		now, _ := time.ParseInLocation("2006-01-02 15:04", clock, zone)
		sent = nil
		if err := s.sendReminders(t.Context(), now); err != nil {
			t.Fatal(err)
		}
		return sent
	}
	// 22 December 2026 is a Tuesday.
	expect(t, at("2026-12-22 07:49"), "[]")
	expect(t, at("2026-12-22 07:50"), "[Jog|Scheduled for 08:00|jog:2026-12-22:08:00:10|/]")
	expect(t, at("2026-12-22 07:51"), "[]") // once only
	expect(t, at("2026-12-22 21:00"), "[How did today go?|2 activities are still open|check-in:2026-12-22:21:00|/]")
	expect(t, at("2026-12-22 23:40"), "[Early|Scheduled for 00:10|early:2026-12-23:00:10:30|/day/2026-12-23]")

	a.push(row("records", "r1", 0, map[string]any{"activityId": "jog", "date": "2026-12-23", "at": "2026-12-22T23:00:00Z", "timezone": "Asia/Kuala_Lumpur", "tagIds": []any{}, "note": "", "values": []any{}}))
	expect(t, at("2026-12-23 07:50"), "[]")     // already done
	expect(t, at("2026-12-24 08:01"), "[]")     // too late to help
	expect(t, len(at("2026-12-28 07:50")), "2") // Monday: jog and swim

	status = 410
	at("2026-12-29 07:50")
	status = 201
	expect(t, at("2026-12-30 07:50"), "[]") // the browser dropped the subscription

	a.must(204, "PUT", "/push/subscription", sub)
	a.must(204, "POST", "/auth/logout", nil)
	expect(t, at("2026-12-31 07:50"), "[]") // signed out
}

func TestScheduleClashes(t *testing.T) {
	now, _ := time.Parse("2006-01-02 15:04", "2027-01-02 08:00")
	before, at, nine, ended := 0, "08:00", "09:00", "2026-12-31"
	due := func(archived bool, schedules ...scheduleRow) int {
		p := plan{
			activities: []activityRow{{ID: "a", Name: "Jog", Archived: archived, RemindBefore: &before}},
			schedules:  map[string][]scheduleRow{"a": schedules},
		}
		return len(p.due(subscription{timezone: "UTC"}, now))
	}
	early := scheduleRow{ID: "z", Kind: "daily", Time: &nine, StartsOn: "2027-01-01", CreatedAt: "2027-01-01T01:00:00.000Z"}
	late := scheduleRow{ID: "a", Kind: "daily", Time: &at, StartsOn: "2027-01-01", CreatedAt: "2027-01-01T02:00:00.000Z"}
	old := scheduleRow{ID: "o", Kind: "daily", Time: &at, StartsOn: "2026-12-01", EndsOn: &ended}
	// The one made last counts, in either order. An archived activity stays quiet.
	expect(t, []int{due(false, early, late), due(false, late, early), due(true, old, late)}, "[1 1 0]")
}

func TestPullNamesTheCopy(t *testing.T) {
	_, web := newTestServer(t, nil)
	a := newDevice(t, web)
	a.join()
	first := a.must(200, "GET", "/sync/pull?cursor=0", nil)["server"]
	a.push(newChange("2026-12-22", "One", 0, nil))
	if again := a.must(200, "GET", "/sync/pull?cursor=0", nil)["server"]; first == nil || first == "" || first != again {
		t.Errorf("%v then %v", first, again)
	}
}

func TestNameOn(t *testing.T) {
	yes, no := true, false
	called := func(name string, jumaat *bool, day string) string {
		return nameOn(activityRow{Name: name, Jumaat: jumaat}, day)
	}
	// 1 January 2027 is a Friday.
	expect(t, []string{called("Zohor", nil, "2027-01-01"), called(" zuhur", &yes, "2027-01-01"), called("Zohor", &no, "2027-01-01"), called("Asar", nil, "2027-01-01"), called("Zohor", nil, "2027-01-02")},
		"[Jumaat Jumaat Zohor Asar Zohor]")
	before, at := 10, "13:15"
	p := plan{
		activities: []activityRow{{ID: "z", Name: "Zohor", RemindBefore: &before}},
		schedules:  map[string][]scheduleRow{"z": {{ActivityID: "z", Kind: "daily", Time: &at, StartsOn: "2026-12-01"}}},
	}
	for day, want := range map[string]string{"2027-01-01": "Jumaat", "2027-01-02": "Zohor"} {
		now, _ := time.Parse("2006-01-02 15:04", day+" 13:05")
		list := p.due(subscription{timezone: "UTC"}, now)
		if len(list) != 1 || list[0].Title != want {
			t.Errorf("%s: %v", day, list)
		}
	}
}

// The sending itself, up to the point where a browser would decrypt it.
func TestPushMessage(t *testing.T) {
	s, _ := newTestServer(t, nil)
	var header http.Header
	var size int64
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		header, size = r.Header, r.ContentLength
		w.WriteHeader(http.StatusCreated)
	}))
	defer service.Close()
	key, _ := ecdh.P256().GenerateKey(rand.Reader)
	b64 := base64.RawURLEncoding.EncodeToString
	to := subscription{endpoint: service.URL, p256dh: b64(key.PublicKey().Bytes()), auth: b64(make([]byte, 16))}
	status, err := s.push.send(t.Context(), to, []byte(`{"title":"Jog"}`))
	if err != nil || status != http.StatusCreated {
		t.Fatal(status, err)
	}
	expect(t, header.Get("Content-Encoding"), "aes128gcm")
	if !strings.Contains(header.Get("Authorization"), s.push.publicKey) || size < 100 {
		t.Errorf("unexpected request: %v, %d bytes", header, size)
	}
}

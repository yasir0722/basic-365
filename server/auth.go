package main

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/mail"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/crypto/argon2"
)

const (
	sessionLife = 90 * 24 * time.Hour
	minPassword = 10

	sessionCookie = "session"
	deviceCookie  = "device"
)

type user struct {
	ID          string `json:"id"`
	Email       string `json:"email"`
	HasPassword bool   `json:"hasPassword"`
}

type session struct {
	hash []byte
	user user
}

var (
	errSignedOut = problem{http.StatusUnauthorized, "signed_out", "Sign in to continue."}
	errWrong     = problem{http.StatusUnauthorized, "wrong_credentials", "That email and password don’t match. If you joined with Google, sign in with Google."}
	errSlowDown  = problem{http.StatusTooManyRequests, "slow_down", "Too many attempts. Wait a few minutes, then try again."}
	errTaken     = problem{http.StatusConflict, "email_taken", "That email already has an account. Sign in instead."}
)

// Passwords. Argon2id with OWASP's recommended minimums, stored in PHC format.

const argonTime, argonMemory, argonThreads = 2, 19 * 1024, 1

// Hashing is deliberately expensive (19 MB each time), so only two run at once.
var hashing = make(chan struct{}, 2)

func argon(password string, salt []byte, t, m uint32, p uint8) []byte {
	hashing <- struct{}{}
	defer func() { <-hashing }()
	return argon2.IDKey([]byte(password), salt, t, m, p, 32)
}

func hashPassword(password string) string {
	salt := make([]byte, 16)
	rand.Read(salt)
	b64 := base64.RawStdEncoding.EncodeToString
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s", argon2.Version, argonMemory, argonTime, argonThreads,
		b64(salt), b64(argon(password, salt, argonTime, argonMemory, argonThreads)))
}

func checkPassword(password, encoded string) bool {
	parts := strings.Split(encoded, "$")
	if len(parts) != 6 || parts[1] != "argon2id" {
		return false
	}
	var m, t uint32
	var p uint8
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &m, &t, &p); err != nil {
		return false
	}
	salt, err1 := base64.RawStdEncoding.DecodeString(parts[4])
	want, err2 := base64.RawStdEncoding.DecodeString(parts[5])
	if err1 != nil || err2 != nil {
		return false
	}
	return subtle.ConstantTimeCompare(argon(password, salt, t, m, p), want) == 1
}

// Checked when no account matches, so a reply's timing doesn't reveal that.
var decoyHash = sync.OnceValue(func() string { return hashPassword("no such account") })

func passwordProblem(password string) error {
	if n := utf8.RuneCountInString(password); n < minPassword {
		return problem{http.StatusBadRequest, "weak_password", fmt.Sprintf("Use at least %d characters.", minPassword)}
	} else if n > 200 {
		return problem{http.StatusBadRequest, "weak_password", "Use at most 200 characters."}
	}
	return nil
}

func cleanEmail(text string) (string, error) {
	text = strings.ToLower(strings.TrimSpace(text))
	address, err := mail.ParseAddress(text)
	if err != nil || address.Address != text || len(text) > 254 || !strings.Contains(text[strings.LastIndex(text, "@"):], ".") {
		return "", problem{http.StatusBadRequest, "bad_email", "Enter a valid email address."}
	}
	return text, nil
}

// Rate limits, kept in memory: this runs as a single process.

type limiter struct {
	mu     sync.Mutex
	counts map[string]*window
}
type window struct {
	n    int
	ends time.Time
}

func newLimiter() *limiter { return &limiter{counts: map[string]*window{}} }

func (l *limiter) allow(key string, max int, per time.Duration) bool {
	return l.spend(key, 1, max, per)
}

func (l *limiter) spend(key string, amount, max int, per time.Duration) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	w := l.counts[key]
	if w == nil || now.After(w.ends) {
		w = &window{ends: now.Add(per)}
		l.counts[key] = w
	}
	w.n += amount
	return w.n <= max
}

func (l *limiter) sweep() {
	l.mu.Lock()
	defer l.mu.Unlock()
	for key, w := range l.counts {
		if time.Now().After(w.ends) {
			delete(l.counts, key)
		}
	}
}

// clientIP is who a rate limit counts. One IPv6 customer has at least a /64, with
// endless addresses in it, so those are counted together.
func (s *server) clientIP(r *http.Request) string { return s.clientNetwork(r, 64) }

func (s *server) clientNetwork(r *http.Request, v6bits int) string {
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	if s.trustProxy && net.ParseIP(r.Header.Get("X-Forwarded-For")) != nil {
		host = r.Header.Get("X-Forwarded-For")
	}
	ip := net.ParseIP(host)
	if ip == nil || ip.To4() != nil {
		return ip.String()
	}
	return ip.Mask(net.CIDRMask(v6bits, 128)).String()
}

// Sessions. The cookie holds a random token; the database only its hash.

func (s *server) secure() bool { return strings.HasPrefix(s.origin, "https://") }

// cookieName adds the prefix that stops other subdomains from setting our cookies.
func (s *server) cookieName(name string) string {
	if s.secure() {
		return "__Host-" + name
	}
	return name
}

func (s *server) setCookie(w http.ResponseWriter, name, value string, life time.Duration) {
	age := int(life.Seconds())
	if value == "" {
		age = -1
	}
	http.SetCookie(w, &http.Cookie{
		Name: s.cookieName(name), Value: value, Path: "/", MaxAge: age,
		HttpOnly: true, Secure: s.secure(), SameSite: http.SameSiteLaxMode,
	})
}

// A device that has signed in to an account keeps a mark for it. Strangers who keep
// guessing that account's password then can't use up its owner's attempts. The mark
// alone opens nothing.

func (s *server) deviceMark(email string) string {
	mac := hmac.New(sha256.New, s.deviceKey)
	mac.Write([]byte(email))
	return hex.EncodeToString(mac.Sum(nil))
}

func (s *server) rememberDevice(w http.ResponseWriter, email string) {
	s.setCookie(w, deviceCookie, s.deviceMark(email), 365*24*time.Hour)
}

func (s *server) knowsDevice(r *http.Request, email string) bool {
	cookie, err := r.Cookie(s.cookieName(deviceCookie))
	return err == nil && hmac.Equal([]byte(cookie.Value), []byte(s.deviceMark(email)))
}

func (s *server) mayLogin(r *http.Request, email string) bool {
	if s.knowsDevice(r, email) {
		return s.limits.allow("login known "+email, 20, 10*time.Minute)
	}
	ip := s.clientIP(r)
	// The last limit slows guessing one account from many addresses.
	return s.limits.allow("login "+ip, 30, 10*time.Minute) &&
		s.limits.allow("login "+ip+" "+email, 10, 10*time.Minute) &&
		s.limits.allow("login * "+email, 300, time.Hour)
}

func hashToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

func (s *server) startSession(ctx context.Context, w http.ResponseWriter, userID string) error {
	token := rand.Text() + rand.Text()
	if _, err := s.db.Exec(ctx, `insert into sessions (token_hash, user_id) values ($1, $2)`, hashToken(token), userID); err != nil {
		return err
	}
	s.setCookie(w, sessionCookie, token, sessionLife)
	return nil
}

func (s *server) authenticate(w http.ResponseWriter, r *http.Request) (session, error) {
	cookie, err := r.Cookie(s.cookieName(sessionCookie))
	if err != nil {
		return session{}, errSignedOut
	}
	current := session{hash: hashToken(cookie.Value)}
	var used time.Time
	err = s.db.QueryRow(r.Context(), `
		select u.id, u.email, u.password_hash is not null, s.used_at
		from sessions s join users u on u.id = s.user_id
		where s.token_hash = $1 and s.used_at > $2`, current.hash, time.Now().Add(-sessionLife),
	).Scan(&current.user.ID, &current.user.Email, &current.user.HasPassword, &used)
	if errors.Is(err, pgx.ErrNoRows) {
		return session{}, errSignedOut
	}
	if err != nil {
		return session{}, err
	}
	if time.Since(used) > 24*time.Hour {
		if _, err := s.db.Exec(r.Context(), `update sessions set used_at = now() where token_hash = $1`, current.hash); err != nil {
			return session{}, err
		}
		s.setCookie(w, sessionCookie, cookie.Value, sessionLife)
		s.rememberDevice(w, current.user.Email)
	}
	return current, nil
}

// Handlers

func (s *server) authConfig(w http.ResponseWriter, _ *http.Request) error {
	writeJSON(w, http.StatusOK, map[string]any{"google": s.googleID != "", "pushKey": s.push.publicKey})
	return nil
}

type credentials struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (s *server) register(w http.ResponseWriter, r *http.Request) error {
	var in credentials
	if err := readJSON(w, r, 4096, &in); err != nil {
		return err
	}
	email, err := cleanEmail(in.Email)
	if err != nil {
		return err
	}
	if err := passwordProblem(in.Password); err != nil {
		return err
	}
	if !s.limits.allow("register "+s.clientIP(r), 10, time.Hour) ||
		!s.limits.allow("register many "+s.clientNetwork(r, 48), 30, time.Hour) {
		return errSlowDown
	}
	u := user{Email: email, HasPassword: true}
	err = s.db.QueryRow(r.Context(), `insert into users (email, password_hash) values ($1, $2) returning id`,
		email, hashPassword(in.Password)).Scan(&u.ID)
	var conflict *pgconn.PgError
	if errors.As(err, &conflict) && conflict.Code == "23505" {
		return errTaken
	}
	if err != nil {
		return err
	}
	if err := s.startSession(r.Context(), w, u.ID); err != nil {
		return err
	}
	s.rememberDevice(w, email)
	writeJSON(w, http.StatusCreated, u)
	return nil
}

func (s *server) login(w http.ResponseWriter, r *http.Request) error {
	var in credentials
	if err := readJSON(w, r, 4096, &in); err != nil {
		return err
	}
	email := strings.ToLower(strings.TrimSpace(in.Email))
	if len(email) > 254 || len(in.Password) > 800 || !s.mayLogin(r, email) {
		return errSlowDown
	}
	u := user{Email: email, HasPassword: true}
	var hash *string
	err := s.db.QueryRow(r.Context(), `select id, password_hash from users where email = $1`, email).Scan(&u.ID, &hash)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if hash == nil {
		checkPassword(in.Password, decoyHash())
		return errWrong
	}
	if !checkPassword(in.Password, *hash) {
		return errWrong
	}
	if err := s.startSession(r.Context(), w, u.ID); err != nil {
		return err
	}
	s.rememberDevice(w, email)
	writeJSON(w, http.StatusOK, u)
	return nil
}

func (s *server) me(w http.ResponseWriter, _ *http.Request, current session) error {
	writeJSON(w, http.StatusOK, current.user)
	return nil
}

func (s *server) logout(w http.ResponseWriter, r *http.Request, current session) error {
	if _, err := s.db.Exec(r.Context(), `delete from sessions where token_hash = $1`, current.hash); err != nil {
		return err
	}
	s.setCookie(w, sessionCookie, "", 0)
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (s *server) logoutOthers(w http.ResponseWriter, r *http.Request, current session) error {
	tag, err := s.db.Exec(r.Context(), `delete from sessions where user_id = $1 and token_hash <> $2`, current.user.ID, current.hash)
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]int64{"signedOut": tag.RowsAffected()})
	return nil
}

// confirm checks the password again before something that can't be undone.
func (s *server) confirm(r *http.Request, current session, password string) error {
	if !s.limits.allow("confirm "+current.user.ID, 10, 10*time.Minute) {
		return errSlowDown
	}
	var hash *string
	if err := s.db.QueryRow(r.Context(), `select password_hash from users where id = $1`, current.user.ID).Scan(&hash); err != nil {
		return err
	}
	if hash == nil || len(password) > 800 || !checkPassword(password, *hash) {
		// Not 401: that would mean the session has ended.
		return problem{http.StatusForbidden, "wrong_password", "That isn’t your current password."}
	}
	return nil
}

func (s *server) changePassword(w http.ResponseWriter, r *http.Request, current session) error {
	var in struct{ Current, Next string }
	if err := readJSON(w, r, 4096, &in); err != nil {
		return err
	}
	if err := passwordProblem(in.Next); err != nil {
		return err
	}
	if err := s.confirm(r, current, in.Current); err != nil {
		return err
	}
	hash := hashPassword(in.Next)
	err := pgx.BeginFunc(r.Context(), s.db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(r.Context(), `update users set password_hash = $2 where id = $1`, current.user.ID, hash); err != nil {
			return err
		}
		_, err := tx.Exec(r.Context(), `delete from sessions where user_id = $1 and token_hash <> $2`, current.user.ID, current.hash)
		return err
	})
	if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (s *server) deleteAccount(w http.ResponseWriter, r *http.Request, current session) error {
	var in credentials
	if err := readJSON(w, r, 4096, &in); err != nil {
		return err
	}
	if current.user.HasPassword {
		if err := s.confirm(r, current, in.Password); err != nil {
			return err
		}
	} else if strings.ToLower(strings.TrimSpace(in.Email)) != current.user.Email {
		return problem{http.StatusForbidden, "wrong_email", "That isn’t this account’s email address."}
	}
	// Everything the account owns goes with it.
	if _, err := s.db.Exec(r.Context(), `delete from users where id = $1`, current.user.ID); err != nil {
		return err
	}
	s.setCookie(w, sessionCookie, "", 0)
	s.setCookie(w, deviceCookie, "", 0)
	w.WriteHeader(http.StatusNoContent)
	return nil
}

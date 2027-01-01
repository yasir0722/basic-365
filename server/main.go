// Command basic365 is the Basic 365 API server: accounts, sync and push
// reminders. The app itself works without it.
package main

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
	_ "time/tzdata" // Reminders need time zones even where the system has none.

	"github.com/jackc/pgx/v5/pgxpool"
)

type config struct {
	addr, databaseURL string
	// Where people open the app, such as https://basic365.example.
	origin string
	// Believe X-Forwarded-For. Only safe when nginx is the only way in.
	trustProxy                           bool
	googleID, googleSecret, googleIssuer string
}

func env(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}

func loadConfig() config {
	return config{
		addr:         env("BASIC365_ADDR", "127.0.0.1:8365"),
		databaseURL:  os.Getenv("BASIC365_DATABASE_URL"),
		origin:       strings.TrimRight(env("BASIC365_ORIGIN", "http://localhost:5173"), "/"),
		trustProxy:   os.Getenv("BASIC365_TRUST_PROXY") == "1",
		googleID:     os.Getenv("BASIC365_GOOGLE_CLIENT_ID"),
		googleSecret: os.Getenv("BASIC365_GOOGLE_CLIENT_SECRET"),
		googleIssuer: "https://accounts.google.com",
	}
}

type server struct {
	config
	db     *pgxpool.Pool
	limits *limiter
	google googleProvider
	push   pusher
	// Signs the mark of a device that has signed in before.
	deviceKey []byte
	maxTotal  int64
	// Syncing holds megabytes in memory, and the server has few to spare.
	syncing chan struct{}
}

func newServer(ctx context.Context, cfg config) (*server, error) {
	if cfg.databaseURL == "" {
		return nil, errors.New("BASIC365_DATABASE_URL is not set")
	}
	db, err := pgxpool.New(ctx, cfg.databaseURL)
	if err != nil {
		return nil, err
	}
	if err := migrate(ctx, db); err != nil {
		db.Close()
		return nil, err
	}
	s := &server{config: cfg, db: db, limits: newLimiter(), maxTotal: maxTotal, syncing: make(chan struct{}, 2)}
	deviceKey, err := keep(ctx, db, "device", rand.Text()+rand.Text())
	if err != nil {
		db.Close()
		return nil, err
	}
	s.deviceKey = []byte(deviceKey)
	if s.push, err = newPusher(ctx, db, cfg.origin); err != nil {
		db.Close()
		return nil, err
	}
	return s, nil
}

func (s *server) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/health", func(w http.ResponseWriter, r *http.Request) {
		if err := s.db.Ping(r.Context()); err != nil {
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"status": "database unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	handle := func(pattern string, h func(http.ResponseWriter, *http.Request) error) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) { respond(w, r, h(w, r)) })
	}
	private := func(pattern string, h func(http.ResponseWriter, *http.Request, session) error) {
		handle(pattern, func(w http.ResponseWriter, r *http.Request) error {
			current, err := s.authenticate(w, r)
			if err != nil {
				return err
			}
			return h(w, r, current)
		})
	}

	heavy := func(h func(http.ResponseWriter, *http.Request, session) error) func(http.ResponseWriter, *http.Request, session) error {
		return func(w http.ResponseWriter, r *http.Request, current session) error {
			select {
			case s.syncing <- struct{}{}:
				defer func() { <-s.syncing }()
				return h(w, r, current)
			case <-r.Context().Done():
				return r.Context().Err()
			}
		}
	}

	handle("GET /api/v1/auth/config", s.authConfig)
	handle("POST /api/v1/auth/register", s.register)
	handle("POST /api/v1/auth/login", s.login)
	mux.HandleFunc("GET /api/v1/auth/google", s.googleStart)
	mux.HandleFunc("GET /api/v1/auth/google/callback", s.googleCallback)
	private("GET /api/v1/auth/me", s.me)
	private("DELETE /api/v1/auth/me", s.deleteAccount)
	private("POST /api/v1/auth/password", s.changePassword)
	private("POST /api/v1/auth/logout", s.logout)
	private("POST /api/v1/auth/logout-others", s.logoutOthers)
	private("GET /api/v1/sync/pull", heavy(s.pull))
	private("POST /api/v1/sync/push", heavy(s.pushChanges))
	private("GET /api/v1/sync/status", s.syncStatus)
	private("PUT /api/v1/push/subscription", s.subscribe)
	private("DELETE /api/v1/push/subscription", s.unsubscribe)
	handle("/api/", func(http.ResponseWriter, *http.Request) error {
		return problem{http.StatusNotFound, "not_found", "Not found."}
	})

	// Refuses state-changing requests that other sites make with our cookie.
	guard := http.NewCrossOriginProtection()
	guard.SetDenyHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		respond(w, r, problem{http.StatusForbidden, "cross_origin", "Request refused."})
	}))
	return guard.Handler(mux)
}

// problem is an error that is safe to show to the person using the app.
type problem struct {
	status  int
	code    string
	message string
}

func (p problem) Error() string { return p.code }

func respond(w http.ResponseWriter, r *http.Request, err error) {
	if err == nil {
		return
	}
	var p problem
	if !errors.As(err, &p) {
		if r.Context().Err() == nil {
			slog.Error("request failed", "method", r.Method, "path", r.URL.Path, "error", err)
		}
		p = problem{http.StatusInternalServerError, "internal", "Something went wrong. Try again shortly."}
	}
	writeJSON(w, p.status, map[string]string{"error": p.code, "message": p.message})
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(body); err != nil {
		slog.Debug("write response", "error", err)
	}
}

func readJSON(w http.ResponseWriter, r *http.Request, limit int64, into any) error {
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit)).Decode(into)
	var tooBig *http.MaxBytesError
	if errors.As(err, &tooBig) {
		return problem{http.StatusRequestEntityTooLarge, "too_large", "That is too much data at once."}
	}
	var known problem
	if errors.As(err, &known) {
		return known
	}
	if err != nil {
		return problem{http.StatusBadRequest, "bad_request", "The request could not be read."}
	}
	return nil
}

func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	s, err := newServer(ctx, loadConfig())
	if err != nil {
		return err
	}
	defer s.db.Close()

	web := &http.Server{
		Addr:              s.addr,
		Handler:           s.routes(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	background := make(chan struct{})
	go func() {
		defer close(background)
		s.runJobs(ctx)
	}()
	failed := make(chan error, 1)
	go func() { failed <- web.ListenAndServe() }()
	slog.Info("listening", "addr", s.addr, "origin", s.origin, "google", s.googleID != "")

	select {
	case err := <-failed:
		stop()
		<-background
		return err
	case <-ctx.Done():
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	err = web.Shutdown(shutdown)
	<-background
	return err
}

func main() {
	if err := run(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		slog.Error("server stopped", "error", err)
		os.Exit(1)
	}
}

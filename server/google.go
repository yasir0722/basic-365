package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"github.com/jackc/pgx/v5"
	"golang.org/x/oauth2"
)

// Google sign-in runs on the server, so the app loads no scripts from Google.

const googleCookie = "google-signin"

type googleProvider struct {
	mu       sync.Mutex
	provider *oidc.Provider
}

func (g *googleProvider) get(issuer string) (*oidc.Provider, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.provider == nil {
		// The provider keeps this context to refresh keys, so it must outlive the request.
		ctx := oidc.ClientContext(context.Background(), &http.Client{Timeout: 10 * time.Second})
		p, err := oidc.NewProvider(ctx, issuer)
		if err != nil {
			return nil, err
		}
		g.provider = p
	}
	return g.provider, nil
}

func (s *server) oauth(p *oidc.Provider) *oauth2.Config {
	return &oauth2.Config{
		ClientID: s.googleID, ClientSecret: s.googleSecret, Endpoint: p.Endpoint(),
		RedirectURL: s.origin + "/api/v1/auth/google/callback",
		Scopes:      []string{oidc.ScopeOpenID, "email"},
	}
}

// finish returns to the app, which shows a message for each outcome.
func (s *server) finish(w http.ResponseWriter, r *http.Request, outcome string) {
	http.Redirect(w, r, s.origin+"/#/account/"+outcome, http.StatusSeeOther)
}

func (s *server) googleStart(w http.ResponseWriter, r *http.Request) {
	if s.googleID == "" || !s.limits.allow("google "+s.clientIP(r), 30, 10*time.Minute) {
		s.finish(w, r, "google-failed")
		return
	}
	p, err := s.google.get(s.googleIssuer)
	if err != nil {
		slog.Error("google discovery", "error", err)
		s.finish(w, r, "google-failed")
		return
	}
	state, nonce, verifier := rand.Text(), rand.Text(), oauth2.GenerateVerifier()
	s.setCookie(w, googleCookie, state+"."+nonce+"."+verifier, 10*time.Minute)
	w.Header().Set("Cache-Control", "no-store")
	http.Redirect(w, r, s.oauth(p).AuthCodeURL(state, oidc.Nonce(nonce), oauth2.S256ChallengeOption(verifier)), http.StatusSeeOther)
}

var errGoogleEmailTaken = errors.New("email belongs to a password account")

func (s *server) googleCallback(w http.ResponseWriter, r *http.Request) {
	id, err := s.googleUser(r)
	s.setCookie(w, googleCookie, "", 0)
	w.Header().Set("Cache-Control", "no-store")
	if err == nil {
		err = s.startSession(r.Context(), w, id)
	}
	switch {
	case err == nil:
		s.finish(w, r, "welcome")
	case errors.Is(err, errGoogleEmailTaken):
		s.finish(w, r, "google-exists")
	default:
		slog.Warn("google sign-in", "error", err)
		s.finish(w, r, "google-failed")
	}
}

// googleUser checks Google's answer and returns the account's id.
func (s *server) googleUser(r *http.Request) (string, error) {
	cookie, err := r.Cookie(s.cookieName(googleCookie))
	if err != nil {
		return "", errors.New("sign-in expired")
	}
	parts := strings.Split(cookie.Value, ".")
	if len(parts) != 3 || subtle.ConstantTimeCompare([]byte(parts[0]), []byte(r.FormValue("state"))) != 1 {
		return "", errors.New("state does not match")
	}
	p, err := s.google.get(s.googleIssuer)
	if err != nil {
		return "", err
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	token, err := s.oauth(p).Exchange(ctx, r.FormValue("code"), oauth2.VerifierOption(parts[2]))
	if err != nil {
		return "", err
	}
	raw, _ := token.Extra("id_token").(string)
	// Checks the signature, issuer, audience and expiry.
	idToken, err := p.Verifier(&oidc.Config{ClientID: s.googleID}).Verify(ctx, raw)
	if err != nil {
		return "", err
	}
	if idToken.Nonce != parts[1] {
		return "", errors.New("nonce does not match")
	}
	var claims struct {
		Email    string `json:"email"`
		Verified bool   `json:"email_verified"`
	}
	if err := idToken.Claims(&claims); err != nil {
		return "", err
	}

	var id string
	err = s.db.QueryRow(ctx, `select id from users where google_sub = $1`, idToken.Subject).Scan(&id)
	if !errors.Is(err, pgx.ErrNoRows) {
		return id, err
	}
	if !claims.Verified {
		return "", errors.New("email is not verified")
	}
	email, err := cleanEmail(claims.Email)
	if err != nil {
		return "", err
	}
	// Password accounts don't prove who owns the address, so never join the two
	// automatically: whoever registered it first would gain access.
	err = s.db.QueryRow(ctx, `insert into users (email, google_sub) values ($1, $2)
		on conflict (email) do nothing returning id`, email, idToken.Subject).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", errGoogleEmailTaken
	}
	return id, err
}

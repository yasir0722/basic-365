package main

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/go-jose/go-jose/v4"
)

// fakeGoogle signs in as whoever `claims` describes.
type fakeGoogle struct {
	*httptest.Server
	claims    map[string]any
	challenge string
	nonce     string
}

func newFakeGoogle(t *testing.T) *fakeGoogle {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	g := &fakeGoogle{}
	mux := http.NewServeMux()
	mux.HandleFunc("/.well-known/openid-configuration", func(w http.ResponseWriter, _ *http.Request) {
		json.NewEncoder(w).Encode(map[string]any{
			"issuer": g.URL, "authorization_endpoint": g.URL + "/auth", "token_endpoint": g.URL + "/token",
			"jwks_uri": g.URL + "/keys", "id_token_signing_alg_values_supported": []string{"RS256"},
		})
	})
	mux.HandleFunc("/keys", func(w http.ResponseWriter, _ *http.Request) {
		json.NewEncoder(w).Encode(jose.JSONWebKeySet{Keys: []jose.JSONWebKey{{Key: &key.PublicKey, KeyID: "k", Algorithm: "RS256", Use: "sig"}}})
	})
	mux.HandleFunc("/auth", func(w http.ResponseWriter, r *http.Request) {
		g.challenge, g.nonce = r.FormValue("code_challenge"), r.FormValue("nonce")
		http.Redirect(w, r, r.FormValue("redirect_uri")+"?code=c&state="+url.QueryEscape(r.FormValue("state")), http.StatusFound)
	})
	mux.HandleFunc("/token", func(w http.ResponseWriter, r *http.Request) {
		sum := sha256.Sum256([]byte(r.FormValue("code_verifier")))
		if base64.RawURLEncoding.EncodeToString(sum[:]) != g.challenge {
			http.Error(w, "bad verifier", http.StatusBadRequest)
			return
		}
		claims := map[string]any{"iss": g.URL, "aud": "client", "exp": time.Now().Add(time.Hour).Unix(), "iat": time.Now().Unix(), "nonce": g.nonce}
		for k, v := range g.claims {
			claims[k] = v
		}
		signer, _ := jose.NewSigner(jose.SigningKey{Algorithm: jose.RS256, Key: jose.JSONWebKey{Key: key, KeyID: "k"}}, nil)
		body, _ := json.Marshal(claims)
		signed, _ := signer.Sign(body)
		token, _ := signed.CompactSerialize()
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"access_token": "a", "token_type": "Bearer", "id_token": token})
	})
	g.Server = httptest.NewServer(mux)
	t.Cleanup(g.Close)
	return g
}

func TestGoogle(t *testing.T) {
	google := newFakeGoogle(t)
	_, web := newTestServer(t, func(c *config) {
		c.googleID, c.googleSecret, c.googleIssuer = "client", "secret", google.URL
	})
	// signIn follows the redirects and returns where the app would open.
	signIn := func(d *device) string {
		t.Helper()
		d.http.CheckRedirect = func(r *http.Request, _ []*http.Request) error {
			if r.URL.Fragment != "" {
				return http.ErrUseLastResponse
			}
			return nil
		}
		res, err := d.http.Get(web.URL + "/api/v1/auth/google")
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		_, after, _ := strings.Cut(res.Header.Get("Location"), "#/account/")
		return after
	}

	email := newEmail()
	google.claims = map[string]any{"sub": email, "email": email, "email_verified": true}
	a, b := newDevice(t, web), newDevice(t, web)
	expect(t, signIn(a), "welcome")
	me := a.must(200, "GET", "/auth/me", nil)
	expect(t, me["hasPassword"], "false")
	expect(t, signIn(b), "welcome")
	expect(t, b.must(200, "GET", "/auth/me", nil)["id"], me["id"].(string))
	b.must(401, "POST", "/auth/login", credentials{email, ""}) // no password to guess

	a.must(403, "DELETE", "/auth/me", credentials{Email: "someone@else.com"})
	a.must(204, "DELETE", "/auth/me", credentials{Email: email})

	// A password account is never handed to a matching Google address.
	taken := newDevice(t, web).join()
	google.claims = map[string]any{"sub": taken, "email": taken, "email_verified": true}
	c := newDevice(t, web)
	expect(t, signIn(c), "google-exists")
	c.must(401, "GET", "/auth/me", nil)

	for name, claims := range map[string]map[string]any{
		"unverified": {"sub": "u" + email, "email": newEmail(), "email_verified": false},
		"audience":   {"sub": "v" + email, "email": newEmail(), "email_verified": true, "aud": "someone-else"},
		"nonce":      {"sub": "w" + email, "email": newEmail(), "email_verified": true, "nonce": "old"},
		"expired":    {"sub": "x" + email, "email": newEmail(), "email_verified": true, "exp": 1000},
	} {
		google.claims = claims
		if got := signIn(newDevice(t, web)); got != "google-failed" {
			t.Errorf("%s: %s", name, got)
		}
	}

	res, _ := a.http.Get(web.URL + "/api/v1/auth/google/callback?code=c&state=forged")
	res.Body.Close()
	a.must(401, "GET", "/auth/me", nil)
}

func TestGoogleCookie(t *testing.T) {
	google := newFakeGoogle(t)
	s, _ := newTestServer(t, func(c *config) {
		c.origin = "https://basic365.test"
		c.googleID, c.googleSecret, c.googleIssuer = "client", "secret", google.URL
	})
	rec := httptest.NewRecorder()
	s.routes().ServeHTTP(rec, httptest.NewRequest("GET", "/api/v1/auth/google", nil))
	cookie := rec.Result().Cookies()[0]
	if cookie.Name != "__Host-google-signin" || !cookie.Secure || !cookie.HttpOnly || cookie.Path != "/" || cookie.Domain != "" {
		t.Errorf("weak cookie: %v", cookie)
	}
	// One planted by another subdomain can't have the prefix, and is ignored.
	r := httptest.NewRequest("GET", "/api/v1/auth/google/callback?code=c&state=s", nil)
	r.AddCookie(&http.Cookie{Name: "google-signin", Value: "s.n.v"})
	if _, err := s.googleUser(r); err == nil || err.Error() != "sign-in expired" {
		t.Errorf("planted cookie: %v", err)
	}
}

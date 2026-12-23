package app

import (
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"math/big"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
)

// TestOIDC signs in against a minimal provider that checks PKCE and signs real RS256 tokens.
func TestOIDC(t *testing.T) {
	key, _ := rsa.GenerateKey(rand.Reader, 2048)
	b64 := base64.RawURLEncoding.EncodeToString
	var issuer, nonce, challenge string
	verified := true
	idp := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/.well-known/openid-configuration":
			json.NewEncoder(w).Encode(map[string]any{"issuer": issuer, "authorization_endpoint": issuer + "/auth", "token_endpoint": issuer + "/token",
				"jwks_uri": issuer + "/keys", "id_token_signing_alg_values_supported": []string{"RS256"}})
		case "/keys":
			json.NewEncoder(w).Encode(map[string]any{"keys": []any{map[string]any{"kty": "RSA", "alg": "RS256", "kid": "k", "n": b64(key.N.Bytes()), "e": b64(big.NewInt(int64(key.E)).Bytes())}}})
		case "/token":
			sum := sha256.Sum256([]byte(r.FormValue("code_verifier")))
			if b64(sum[:]) != challenge {
				w.WriteHeader(400)
				return
			}
			claims, _ := json.Marshal(map[string]any{"iss": issuer, "aud": "formsette", "sub": "42", "exp": now() + 60, "iat": now(), "nonce": nonce,
				"email": "Prof@Campus.edu", "email_verified": verified, "name": "Prof"})
			body := b64([]byte(`{"alg":"RS256","kid":"k"}`)) + "." + b64(claims)
			digest := sha256.Sum256([]byte(body))
			sig, _ := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, digest[:])
			json.NewEncoder(w).Encode(map[string]any{"access_token": "a", "token_type": "Bearer", "id_token": body + "." + b64(sig)})
		}
	}))
	defer idp.Close()
	issuer = idp.URL

	e := newEnv(t)
	e.s.cfg.OIDCIssuer, e.s.cfg.OIDCClient = issuer, "formsette"
	signIn := func(tamper bool) (*client, int) {
		c := e.anon()
		c.http.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
		res, err := c.http.Get(e.url + "/api/auth/oidc/start")
		if err != nil || res.StatusCode != 302 {
			t.Fatal(err, res.Status)
		}
		to, _ := url.Parse(res.Header.Get("Location"))
		nonce, challenge = to.Query().Get("nonce"), to.Query().Get("code_challenge")
		state := to.Query().Get("state")
		if tamper {
			state += "x"
		}
		res, err = c.http.Get(e.url + "/api/auth/oidc/callback?code=c&state=" + state)
		if err != nil {
			t.Fatal(err)
		}
		return c, res.StatusCode
	}
	verified = false
	if _, code := signIn(false); code != 403 {
		t.Fatal("unverified email accepted", code)
	}
	verified = true
	if _, code := signIn(true); code != 400 {
		t.Fatal("bad state accepted", code)
	}
	c, code := signIn(false)
	if code != 302 || c.ok("GET", "/api/me", nil)["user"].(map[string]any)["email"] != "prof@campus.edu" {
		t.Fatal(code)
	}
	// The second sign-in follows the subject, not the address.
	if _, code := signIn(false); code != 302 || e.count("SELECT count(*) FROM users") != 1 {
		t.Fatal(code)
	}
}

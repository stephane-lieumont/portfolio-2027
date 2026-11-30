# ADR-0019 — Admin access: secrets in GitHub, a second factor, server-side sessions

- **Status**: Accepted
- **Date**: 2026-11-15, accepted 2026-11-30
- **Amends**: ADR-0004

## Context

ADR-0004 settled a single admin account read from environment variables (`ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH`) and a stateless signed cookie, and accepted that a stolen cookie stays valid until it expires. The deploy workflow already sends both values from GitHub secrets to the server (`deploy.yml`).

On 2026-11-30 Stéphane settled the back office's entry: « me connecter en tant que superadmin via l'url /admin et un compte sécurisé. Le user/mot de passe sera un secret dans GitHub et ne pourra pas être piratable ». He chose a TOTP second factor and no IP filter at nginx. The back office will hold every piece of content the public site shows (spec 04), so taking it over means defacing the portfolio.

No password is unbreakable on its own: a leak, a phishing page or a keylogger hands it over. What makes the entry hard to take is that a password alone opens nothing.

## Decision

- **Credentials live in GitHub secrets, never in the repository or the database**: `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH` (argon2id, never the password itself) and `ADMIN_TOTP_SECRET` (base32, 160 bits). `pnpm --filter @portfolio/api admin:setup` generates the hash and a fresh TOTP secret locally and prints the `otpauth://` URI to add to an authenticator app. The API refuses to boot in production without all three.
- **Two factors**: the password, then a 6-digit TOTP code (RFC 6238, SHA-1, 30 s, one step of drift either way). A code is accepted once: the last accepted step is remembered, so a code seen over a shoulder cannot be replayed.
- **Changing credentials** is updating the secrets and redeploying the current tag (the deploy workflow's manual run, no rebuild). Each session records a fingerprint of the credentials it was opened with; a session whose fingerprint no longer matches is refused, so rotating any secret revokes every session.
- **Server-side sessions**: the cookie carries a random 256-bit id; the `admin_sessions` table holds only its SHA-256, the CSRF token, the expiry and the last activity. Idle timeout 2 hours, absolute lifetime `SESSION_TTL_HOURS` (12). Logout deletes the row.
- **Cookie**: `__Host-admin` in production (`Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`, no `Domain`); the same without `Secure` and the prefix on plain-HTTP localhost. A new id at every login.
- **CSRF**: besides `SameSite=Strict`, every admin write carries the session's token in an `X-CSRF-Token` header, compared in constant time.
- **Brute force**: the login route allows 5 attempts per address per 15 minutes; every failure waits the same 1 s and logs one line without the address; the answer never says which factor failed.
- **Entry**: the admin UI lives at `/admin` (French tree only), rendered in the browser, never prerendered, `noindex`, absent from the sitemap and never linked. Its API lives under `/api/admin/`. The path is not the protection.
- **No IP allowlist** (Stéphane): he signs in from anywhere.

## Consequences

- Nothing secret is in the repository, the bundle or the database: the database holds hashed session ids only, so its backups reveal no credential.
- **The GitHub account is the root of trust**, with the server's shell: whoever controls either controls the admin (as they already control the site). Its own second factor is not optional.
- Changing the password or the authenticator means a redeploy: a few minutes, no rebuild. Losing the phone is recovered the same way, so there are no recovery codes to keep.
- TOTP resists a leaked password but not a real-time phishing page that relays the code; a passkey would, at the cost of a registration flow and a key stored in the database. Accepted for one person who types the address himself.
- More auth code than ADR-0004 (TOTP, a session table, CSRF, a migration): a larger surface, held in one plugin and tested end to end.
- `SameSite=Strict` means a link to `/admin` from another site lands logged out; fine for an admin nobody links to.
- The 5-per-15-minutes limit is per address: someone hammering from many addresses is slowed by the fixed delay and stopped by the second factor, not by the limit.

## Alternatives considered

- **Keep ADR-0004 as is**: a password alone and no revocation; fails « ne pourra pas être piratable ».
- **Credentials in the database, changed from the back office** (this ADR's first draft): no redeploy to change them, but the TOTP secret then sits in the database and its backups, encrypted with yet another key; Stéphane chose GitHub secrets.
- **Passkey (WebAuthn)**: phishing-resistant, rejected for now (see above).
- **An IP allowlist at nginx**: strong, rejected by Stéphane — his address changes and he wants to sign in on the move.
- **An external identity provider**: rejected in ADR-0004 for one user; nothing changed.

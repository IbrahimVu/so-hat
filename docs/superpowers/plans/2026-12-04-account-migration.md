# ID/password and legacy book migration implementation plan

**Goal:** Owners sign in using a username and password. Existing edit links and keys remembered by a browser lead to mandatory account setup, preserving book IDs, beans and images.

**Architecture:** Extend the supplied Worker in place. Private D1 tables hold password hashes, book ownership, sessions and authentication limits; GitHub remains the public coffee journal store. Only the claim endpoint accepts a legacy edit key. Scrypt protects passwords; HMAC-SHA256 with the existing PEPPER verifies legacy ownership. Session tokens are stored in sessionStorage for the current browser tab, supporting the existing cross-site GitHub Pages/Worker deployment without third-party cookies.

## Tasks

- [x] Add `worker/schema.sql`, the Worker source and Node compatibility configuration. Implement registration, sign-in, sign-out, current user, password recovery, legacy verification/claim and ownership enforcement. Claim account creation and ownership together in a D1 batch. Keep profile creation reserved in D1 before GitHub writes, retaining a recoverable empty slot on a failed write.
- [x] Test using Node's built-in test runner and real SQLite through `node:sqlite`. Inject a fake GitHub API and run request-level tests for key validation, migration, duplicate claims, unauthorized writes, session expiry/revocation and recovery. No tests write to the production Worker.
- [x] Add a buildless account controller and styles. Integrate account routes with the existing hash router. Remove all UI editing privileges derived solely from local edit keys; keep those keys solely for migration. Hide edit keys after successful migration and distinguish GitHub admin sessions from journal accounts.
- [x] Complete the approved personal-book UX: search and result states, prominent add action, grouped forms, public sharing, book settings, responsive text and keyboard-accessible dialogs.
- [x] Run `node --test tests/*.test.mjs`, JavaScript syntax checks, and browser checks with fake API responses. Document private D1 setup, preserving PEPPER, and deploying the new Worker before the updated frontend. Commit the reviewed source on the existing isolated branch.

## Endpoint contract

All account responses are `Cache-Control: no-store`. Writes require an allowed Origin. Session authentication is `Authorization: Bearer <opaque-token>`.

- `POST /auth/register`: `{username,password}` → session, account and one-time recovery code.
- `POST /auth/login`: `{username,password}` → session and owned book IDs.
- `GET /auth/me`: validates the session and returns the account and owned book IDs.
- `POST /auth/logout`: revokes the current token.
- `POST /auth/recover`: `{username,recoveryCode,password}` → rotated recovery code and a new session; previous sessions revoked.
- `POST /auth/legacy`: `{id,key}` → public book for account setup only; an already claimed book asks for sign-in.
- `POST /auth/claim`: `{id,key,username,password}` for a new account, or `{id,key}` with an existing account session → ownership and session. A unique profile constraint prevents two accounts claiming the same book.
- `POST /profiles`: authenticated account creates one book; `GET/PUT/DELETE /profiles/:id` requires that account's ownership.

## Deployment boundary

No Cloudflare deployment credentials are present. Deliver the updated Worker, schema and exact setup instructions. Deploying a frontend against the old Worker must display an upgrade message, and must never silently grant edit access using an old key.

## Verification and delivery

- The integration tests use a real browser against the new Worker handler, SQLite in memory and a fake GitHub service.
- Cloudflare deployment remains an owner action because the task has no Cloudflare deployment credential. Setup and deployment order are documented in `worker/README.md`.

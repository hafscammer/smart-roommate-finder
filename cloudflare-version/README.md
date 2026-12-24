> **Authentication update (Cloudflare Worker):** Google OAuth + Cloudflare Turnstile are combined with WhatsApp OTP for signup and untrusted-device login. Trusted devices expire after 30 days and can be revoked from Profile → Security. Configure the Google, Turnstile and WhatsApp Worker secrets using [the setup guide](docs/google-oauth-turnstile-setup.md) and [WhatsApp OTP guide](docs/whatsapp-otp-auth.md) before deploying.

# RoomieMatch — Cloudflare conversion (v3.3.0-cf.0)

This is a separate Cloudflare Workers + D1 conversion. It does not modify the original Express/Python project. It incorporates the v3.1 AI Lab source plus the supplied `roomiematch-feedback-fix.zip` backend patch and `roomiematch-fix-only.zip` frontend patch.

## Implemented

- Static vanilla-JS frontend served through Workers Assets.
- D1-backed authentication, profiles, discovery/filtering, compatibility scoring, profile extraction/tags, rent estimates, feedback, saves, blocks and reports.
- D1-backed roommate requests and accepted-connection messaging.
- Durable Object WebSocket hub for message/request notifications, typing and read receipts; HTTP history remains authoritative.
- Places lookup and distance calculations.
- Profile photo validation; new photo data URLs are stored in the user's D1 `data_json` (300 KB limit). Existing `/photos/*` files are served from `public/photos`.
- Basic rule-based moderation and smart-reply suggestions.
- Honest AI status: this Worker does **not** load the Python scikit-learn `.joblib` models or run Python inference locally. Feedback is retained in D1; optional retraining can be delegated to a separately configured Python service.
- Role-aware administration: `ADMIN_EMAILS` grants the Admin Dashboard and AI Lab to allowlisted Google accounts. The admin workspace includes platform metrics, member search, suspend/restore, public-listing moderation, member-data erasure, report triage and a 180-day admin audit log. Test Lab remains available to signed-in members and supports up to 12 private interests per account.
- Public Discover is available before sign-in. Public cards expose only offering/seeking, listed price range/currency and city; full profile details require Google sign-in. Members must accept the current Terms and explicitly opt in before their listing is public.
- Published Privacy, Terms, Cookie, Refund and Accessibility pages. Profile controls support personal-data export, account deletion and public-listing visibility.

## Admin roles and public demo

- Sign in to the intended administrator Google account, then add its verified email to the Cloudflare Worker `ADMIN_EMAILS` secret. Never add an admin role through profile fields or client-side settings.
- Configure the deployed Worker secret with `npx wrangler secret put ADMIN_EMAILS` and enter one or more comma-separated account emails. This server-side allowlist is the only source of admin privileges.
- Allowlisted users see the Admin Dashboard and AI Lab. Other signed-in users are redirected away from AI Lab.
- Test Lab is available to all signed-in users. Their interests are saved inside their own D1 user profile and are excluded from public profile responses.
- Google OAuth + Turnstile + WhatsApp OTP are required for member authentication. See the setup guides; do not deploy until all required Worker secrets and an approved authentication template are configured.
- This feature adds no D1 schema migration and does not require the demo-account cleanup migration. It does not seed demo accounts or modify existing user rows.

## Deliberate limitations

- Google OAuth and Turnstile configuration are required. Email/password login, signup, password reset and outbound email verification are disabled. Google sign-in requires a Google-verified email address.
- The Worker cannot train Python models itself. The optional admin retraining endpoint only works when a separate Python AI service and its service/admin tokens are configured.
- This Cloudflare conversion has not undergone an independent penetration test or legal review. It includes Google-only authentication, Turnstile, secure session cookies, origin checks, CSP/HSTS/security headers, D1-backed API rate limits, public listing field minimisation, account suspension/deletion, report moderation and audit logging. Configure Cloudflare edge protections and monitoring, complete the legal operator placeholders, test all user flows, and obtain local legal review before public use. Email delivery is not required by the current Google-only authentication flow.
- Durable Objects and D1 have finite free quotas. Stay within Cloudflare's current free allowances; do not enable paid billing unless you explicitly choose to.

## Existing D1 database

`wrangler.jsonc` points to the existing `roomiematch-db` database ID. The repository no longer seeds demo accounts. Migration `0004_remove_demo_accounts.sql` removes legacy `@demo.test` users and their associated requests, messages, reports, feedback, and saved/blocked references. Back up the database before applying it; it is intentionally destructive to those test records but leaves other user accounts intact. Do not apply it to a database unless you intend to remove those legacy demo records. Historical migrations `0002` and `0003` are retained unchanged for migration-history compatibility; they only update password hashes on legacy demo rows and do not create accounts. Migration `0004` removes those rows. `migrations/0001_schema.sql` is a reference schema for a fresh database only. The Worker creates the small `auth_limits`, `request_limits` and `admin_audit` tables on first use if they are missing.

## Setup

1. Extract this folder to `D:\smart-roommate-finder\cloudflare-version` (or another path). Keep the original project folder unchanged.
2. Install dependencies:
   ```powershell
   npm install
   ```
3. Create `.dev.vars` in this folder with a strong `JWT_SECRET`. If continuing the existing local migration, copy the existing `.dev.vars` securely from the previous Cloudflare workspace rather than generating a different secret; never paste it into chat or commit it.
4. Check the D1 binding in `wrangler.jsonc`. It currently targets the existing database ID. Do not replace it with a new database.
5. Validate syntax:
   ```powershell
   npm run check
   ```
6. Start local Worker development:
   ```powershell
   npm run dev
   ```
   The D1 binding is configured with `remote: true`, so local Worker requests use the existing remote D1 database. Be careful: write requests can modify real D1 records. Use a separate test database for development and never test with customer data.
7. Only after the complete manual/API test plan passes, consider deployment. Deployment registers the Durable Object class migration and publishes the Worker. It does not require adding a payment card for the Free plan, but Cloudflare may change its product limits; stop if any billing/upgrade prompt appears.

## Secrets

Set the production Worker secret only after you decide to deploy:

```powershell
npx wrangler secret put JWT_SECRET
```

Paste the same strong secret used by the existing migration if preserving active tokens is required. Never place it in `wrangler.jsonc`, source files, Git, or this archive. Changing it invalidates all existing JWTs (users must log in again).

## API coverage

- `POST /api/auth/google`, `POST /api/auth/otp/verify`, `POST /api/auth/otp/resend`, `GET /api/auth/me`, `GET /api/auth/devices`, `DELETE /api/auth/devices/:id`, `POST /api/auth/logout-all`
- `POST /api/auth/verify`, `/resend`, `/forgot`, `/reset` (email-dependent routes explicitly return unavailable status)
- `GET /api/public/people` (limited public listing cards only; full public detail returns 401)
- `GET /api/people/me/export`, `DELETE /api/people/me`
- `GET /api/people`, `PUT /api/people/me`, `POST /api/people/tags`, `/extract`, `/price`
- `GET /api/people/:id`, `GET /api/people/:id/similar`, `POST /api/people/:id/feedback|save|block|report`
- `GET|POST /api/requests`, `POST /api/requests/:id/respond`
- `GET /api/messages`, `GET /api/messages/unread`, `POST /api/messages/suggest`, `GET|POST /api/messages/:userId`
- `GET /api/places?city=...`, `GET /api/ai/status`, `POST /api/ws/ticket`, WebSocket `/ws`
- Admin endpoints: `/api/admin/overview`, `/users`, `/reports`, `/audit`, report status updates, user suspend/restore, listing hide/publish and account erasure. Admin retraining is available only when a separate Python service and its service/admin tokens are configured.

## Notes about the source archives

- `roomiematch-v3.1-ai-lab.zip` supplied the complete v3.1 source baseline and model artifacts (model files are not deployed to Workers).
- `roomiematch-feedback-fix.zip` supplied the updated people route.
- `roomiematch-fix-only.zip` supplied the updated frontend `main.js`.

## GitHub deployment to the existing Worker

The deployment target is the existing `roomiematch-api` Worker at `https://roomiematch-api.wick28743.workers.dev/`. The previous `roomiematch-cloudflare` Worker is retained as a backup and is not targeted by this configuration.

Deployment is deliberately **manual only**. The GitHub Actions workflow does not deploy on pushes. After reviewing and merging this change, add a repository Actions secret named `CLOUDFLARE_API_TOKEN` with Cloudflare account permission to edit Workers Scripts and read D1 metadata. Then open **Actions → Deploy RoomieMatch to Cloudflare → Run workflow** when you explicitly want to deploy. No API token or JWT secret belongs in Git.

The Worker uses the existing D1 database ID configured above; do not create a replacement database or run destructive migrations. Before the first deployment to `roomiematch-api`, configure that Worker’s `JWT_SECRET` secret in Cloudflare using the same value as the currently working migration Worker if existing signed-in sessions must remain valid. Secrets are per-Worker and are not copied automatically. Do not paste secrets into GitHub files or chat. The first deployment also registers the `RoomHub` Durable Object class on the target Worker; it does not alter D1 user/profile/request/message rows.

The workflow runs dependency installation, syntax checks, and smoke tests before it invokes Wrangler. A failed check prevents deployment. If Cloudflare presents a billing or plan-upgrade prompt, stop rather than enabling paid services.

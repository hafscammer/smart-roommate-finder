# Google OAuth + required phone number (Cloudflare version)

This Cloudflare release uses Google Identity Services, validated server-side, plus Cloudflare Turnstile and WhatsApp OTP. Every member account must verify its E.164 phone number during signup; logins from untrusted or expired devices also require WhatsApp OTP. Trusted devices remain valid for 30 days. See [WhatsApp OTP authentication](whatsapp-otp-auth.md) for provider setup and security details.

## Required Worker secrets

Configure these on the Worker before deploying:

```powershell
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put TURNSTILE_SITE_KEY
npx wrangler secret put TURNSTILE_SECRET_KEY
```

Optional hostname pinning:

```powershell
npx wrangler secret put TURNSTILE_HOSTNAME
```

Use your exact production hostname, such as `roomiematch-api.wick28743.workers.dev`. The site key is public in principle, but this implementation returns it through the Worker config endpoint so it can be stored as a Worker secret alongside the other settings.

## Google OAuth setup

1. In Google Cloud Console, create/select a project and configure the OAuth consent screen.
2. Create an OAuth Client ID with application type **Web application**.
3. Add the deployed app's origin under Authorized JavaScript origins. Add your local development origin if needed.
4. Copy the Client ID (not the client secret) into `GOOGLE_CLIENT_ID`.
5. The frontend uses Google Identity Services to obtain an ID token. The Worker validates the token with Google's token-info endpoint, checks issuer, audience, expiration, subject, and `email_verified`, and uses the verified email as the account identity.
6. Do not expose or commit any OAuth client secret. This flow does not need a Google client secret.

## Cloudflare Turnstile setup

1. Create a Turnstile widget in the Cloudflare dashboard.
2. Add the production hostname to the widget's allowed hostnames.
3. Store its site key in `TURNSTILE_SITE_KEY` and secret key in `TURNSTILE_SECRET_KEY`.
4. The browser obtains a challenge token. The Worker sends it to Cloudflare Siteverify before accepting every Google sign-in/signup request. The Worker fails closed when Turnstile is not configured.

## Phone number rules

- Required at first account creation, and required to complete onboarding for existing accounts that do not yet have a phone number.
- Must be entered in E.164 format, including `+` and country code (example: `+923001234567`).
- D1 enforces uniqueness through a partial unique index.
- Common placeholder patterns and repeated-digit numbers are rejected.
- Signup and untrusted-device login verify phone ownership through the approved WhatsApp authentication template.
- The number is stored privately in the user's D1 profile, returned only to that same user, and omitted from public profile/discovery responses. The admin directory receives a masked value only.
- Existing accounts are prompted to verify their stored phone number on their next sign-in. Listing, roommate request, and chat actions require a verified phone.

## Existing accounts and compatibility

- A user can continue with Google when the Google-verified email matches their existing RoomieMatch account. This links the Google subject to that account and avoids creating a duplicate account.
- Existing accounts without a phone number are directed to profile completion; the Worker blocks other authenticated API features until a valid phone number is saved.
- Email/password login, signup, password reset, and email verification endpoints are disabled in the Cloudflare Worker.
- The original Express/Python application is a separate deployment target and is not changed by this Cloudflare-specific update.

## Deploy checklist

1. Configure the four Worker secrets above (the hostname secret is optional).
2. Run `npm install` and `npm run check` in `cloudflare-version`.
3. Review the new migration `0005_phone_unique_index.sql`. It creates a unique index and does not delete user records.
4. Back up D1 before applying migrations.
5. Deploy only when explicitly approved. The deployment workflow applies pending migrations after its backup step.
6. Test Google sign-in, new-account phone collection, existing-account linking, invalid phone formats, duplicate phone rejection, Turnstile failure, admin redirect, and privacy of phone fields in discovery responses.

## Cost note

Google OAuth and Cloudflare Turnstile have no per-OTP charge in this flow. This does not guarantee that all Google/Cloudflare account features will remain free forever; check current plan limits and do not accept billing upgrades unless intended.

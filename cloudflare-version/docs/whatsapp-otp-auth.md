# RoomieMatch WhatsApp OTP authentication

## Target behavior

- Keep Google Identity Services as the account identity provider.
- Keep Cloudflare Turnstile as the anti-automation challenge.
- Verify phone ownership using a WhatsApp authentication template during signup.
- Require WhatsApp OTP on the first login from a device that is not trusted.
- Remember a successfully verified device for 30 days, then require OTP again.
- Allow users to revoke trusted devices; password/identity recovery and phone-number changes must invalidate device trust.
- Do not issue an authenticated RoomieMatch session before the required OTP is verified.

## Cloudflare implementation

The migration `0006_whatsapp_otp_auth.sql` adds:
- `otp_challenges`: short-lived, single-use OTP challenges and pending signup profile data.
- `trusted_devices`: hashed device credentials with expiry and revocation metadata.

The delivery adapter in `worker/whatsapp.js` sends a Meta-approved authentication template through the WhatsApp Cloud API. It does not generate, store, or verify OTPs.


Example template definition (create this in WhatsApp Manager or through the WhatsApp Business Account template API):

```json
{
  "name": "roomiematch_login_code",
  "language": "en_US",
  "category": "AUTHENTICATION",
  "components": [
    { "type": "BODY", "add_security_recommendation": true },
    { "type": "FOOTER", "code_expiration_minutes": 5 },
    {
      "type": "BUTTONS",
      "buttons": [
        { "type": "OTP", "otp_type": "COPY_CODE", "text": "Copy code" }
      ]
    }
  ]
}
```

## Required Worker secrets

Configure these only after creating a WhatsApp Business Platform account, registering a sender number, and approving an authentication template:

```powershell
npx wrangler secret put WHATSAPP_GRAPH_API_VERSION
npx wrangler secret put WHATSAPP_PHONE_NUMBER_ID
npx wrangler secret put WHATSAPP_ACCESS_TOKEN
npx wrangler secret put WHATSAPP_OTP_TEMPLATE_NAME
npx wrangler secret put WHATSAPP_OTP_TEMPLATE_LANGUAGE
npx wrangler secret put OTP_PEPPER
```

Use the current Graph API version supported by your Meta app. Create and get Meta approval for an `AUTHENTICATION` template with a `BODY` component (`add_security_recommendation: true`), a `FOOTER` with `code_expiration_minutes: 5`, and a `BUTTONS` component containing an OTP `COPY_CODE` button. Meta supplies the fixed authentication-message wording; the send request passes the generated code as the body parameter and again as the OTP button parameter. The adapter uses the Cloud API's `button` / `sub_type: url` / `index: 0` send format. Do not store access tokens or OTP peppers in source control or `wrangler.jsonc`.

## Security defaults

- Six-digit cryptographically random codes.
- Five-minute expiry and five attempts per challenge.
- Single-use challenges, atomically consumed.
- HMAC-SHA-256 OTP hashes using a dedicated `OTP_PEPPER` secret.
- Resend cooldown of 60 seconds; bounded per-phone, per-account and per-IP sending.
- Device credential generated from cryptographically secure randomness; store only its hash.
- Device trust expires after 30 days and is revocable.
- HttpOnly, Secure, SameSite cookies; never use browser fingerprinting as device proof.
- Never log OTP values, access tokens, device credentials or full provider error payloads.
- Fail closed if WhatsApp delivery is unavailable or the provider is not configured.

## Pricing estimate for Pakistan

The October 1, 2026 Pakistan rate card lists authentication messages at USD 0.015 per delivered message. The PKR equivalent changes with exchange rate, bank conversion and applicable taxes. Budget roughly PKR 4.1–4.2 per delivered OTP at an exchange rate near PKR 277/USD.

| Delivered OTPs | Approximate Meta charge |
| ---: | ---: |
| 100 | PKR 415 |
| 500 | PKR 2,075 |
| 1,000 | PKR 4,150 |
| 5,000 | PKR 20,750 |
| 10,000 | PKR 41,500 |

This estimate excludes applicable taxes and any Business Solution Provider fee. Direct Cloud API use avoids an additional per-message BSP handling fee, but still requires a WhatsApp Business Account, sender number, approved template and payment setup. Rates depend on the recipient's country and can change; confirm the current amount in Meta's official pricing tools before enabling production sends.

## Rollout safety

1. Back up D1 before applying the migration.
2. Configure secrets and an approved authentication template.
3. Test only with allowlisted internal numbers first.
4. Confirm signup cannot create an active session before OTP verification.
5. Confirm existing users are prompted to verify their stored number on first untrusted-device login.
6. Test expired, incorrect, replayed and concurrently submitted codes, resend limits, provider timeouts and device revocation.
7. Deploy only after smoke tests and manual browser tests pass.

This document and schema are foundations, not a claim that OTP authentication is active. The API flow must be wired into the existing Google sign-in handler and frontend before production use.

# Breachbeam

> Shine a light on leaked passwords.

A privacy-first password breach checker. You drop a `.txt` or `.csv` of passwords, the browser
hashes them locally, and only a five-character SHA-1 prefix per password is sent to the
[Pwned Passwords](https://haveibeenpwned.com/Passwords) range API. Results show breach counts,
reuse, common-password hits and a rough strength score. Nothing is uploaded, stored or logged.

Live: <https://breachbeam.com> · Deployed on **Cloudflare Pages**

---

## What is in here

| Path | What it is |
| --- | --- |
| `index.html` | The scanner (hero, tool, explainer, FAQ) |
| `privacy.html` · `terms.html` · `security.html` · `contact.html` | Legal, security and contact pages |
| `404.html` | Custom not-found page |
| `styles.css` | The whole design system, one file |
| `app.js` | Parsing, SHA-1 hashing, k-anonymity lookups, results, redacted CSV export |
| `contact.js` | Contact-form client (posts same-origin to the Pages Function) |
| `email.js` | Email-check client (posts an address to `/api/email`) |
| `functions/api/contact.js` | Cloudflare Pages Function that emails the contact form |
| `functions/api/email.js` | Cloudflare Pages Function that looks an address up in HIBP |
| `functions/_middleware.js` | www → apex redirect, blocks dev files from being served |
| `_headers` | CSP, HSTS, COOP/CORP, Permissions-Policy and caching |
| `_redirects` | `/.well-known/security.txt`, legacy URL redirects |
| `assets/` | Logo and favicon (SVG) |
| `serve.mjs` | Local preview server that also applies `_headers` and clean URLs |
| `wrangler.toml` | Optional config for `wrangler pages deploy` |

No build step, no bundler, no npm runtime dependencies.

Asset URLs are stamped automatically. Pages pins a four-hour cache on `.css` and `.js` regardless
of `_headers`, so the HTML asks for `styles.css?v=__V__` and `functions/_middleware.js` swaps
`__V__` for the deployment's commit hash (`CF_PAGES_COMMIT_SHA`) on the way out. Every deploy
therefore gets fresh asset URLs with no build step and nothing to remember. In local preview
`serve.mjs` substitutes `dev`.

Asset URLs carry a  stamp (). Cloudflare Pages pins a
four-hour cache on / regardless of , so **bump that stamp whenever you edit
,  or ** — otherwise returning visitors keep the old file for a few
hours and the page can look half-styled.

---

## Local development

```bash
node serve.mjs          # http://127.0.0.1:4517
```

`serve.mjs` resolves clean URLs (`/privacy` → `privacy.html`) and applies the security headers
from `_headers`, so CSP problems show up locally instead of in production.

To preview the contact function locally:

```bash
npx wrangler pages dev . --compatibility-date=2026-11-01
```

Create a `.dev.vars` file (git-ignored) for local secrets:

```
RESEND_API_KEY=re_...
CONTACT_TO=you@example.com
CONTACT_FROM=Breachbeam <noreply@breachbeam.com>
HIBP_API_KEY=...            # optional: enables the email breach check
```

Without those variables `/api/contact` answers `503 email_not_configured` and the form tells the
visitor to email directly — it never pretends a message was sent. `/api/email` behaves the same
way: without `HIBP_API_KEY` it answers `503 email_check_not_configured` and the page says the
email check is switched off.

---

## Deploy on Cloudflare Pages

The site is designed for Cloudflare Pages with a Git connection, so every push to `main` deploys.

1. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git**.
2. Pick this repository (`btwfrost/breachbeam`) and the `main` branch.
3. Build settings:
   - **Framework preset:** None
   - **Build command:** *(leave empty)*
   - **Build output directory:** `/`
4. **Save and deploy.** `_headers`, `_redirects`, `404.html` and `functions/` are picked up
   automatically — do not rename them.
5. **Custom domains → Set up a domain →** `breachbeam.com` and `www.breachbeam.com`. If the zone is
   on Cloudflare, DNS is created for you. Keep SSL/TLS mode on **Full (strict)** and enable
   **Always Use HTTPS**.
6. Optional: `npx wrangler pages deploy .` works too, but the Git connection is simpler.

If a deploy complains about the build output directory, delete `wrangler.toml` and set the
dashboard's output directory to `/`. The site is plain static files and needs no build step.

> Connecting a brand-new private repository can fail with Cloudflare error `8000012`
> ("linked to a repository that no longer exists"). That means the Cloudflare GitHub App has not
> been granted access to the repo yet. Fix it at
> <https://github.com/settings/installations> → Cloudflare Pages → **Configure** → add
> `breachbeam`, then connect the project again.

### Required production settings

| Setting | Where | Value |
| --- | --- | --- |
| `RESEND_API_KEY` | Pages → Settings → Environment variables → **Secret** | API key from [resend.com](https://resend.com) |
| `CONTACT_TO` *(optional)* | Same | Inbox for contact messages — defaults to `hello@breachbeam.com` |
| `CONTACT_FROM` *(optional)* | Same | Verified sender — defaults to `Breachbeam <contact@breachbeam.com>` |
| `HIBP_API_KEY` | Same | Have I Been Pwned API v3 key — enables the email check |

Add the variables to **both** Production and Preview so the form works on preview deployments too.
Never commit these values; `wrangler.toml` deliberately contains no secrets.

**Never answer a Pages Function with status 502.** Cloudflare replaces a function's 502 with its
own `error code: 502` page, so the JSON body, the CORS headers and any explanation disappear at
the edge. Upstream failures return 503 here for exactly that reason (see the probe note in
`functions/api/contact.js`).

---

## Email setup

Two separate things:

### 1. The contact form (Resend)

- Create a Resend account, add `breachbeam.com` as a domain, and add the DNS records it gives you
  (SPF + DKIM; add DMARC too: `v=DMARC1; p=none; rua=mailto:hello@breachbeam.com`).
- Create an API key with sending permission and store it as `RESEND_API_KEY`.
- `CONTACT_FROM` must use the verified domain, otherwise Resend rejects the message.
- The function sends to `CONTACT_TO` with `reply_to` set to the visitor's address.

### 2. Addresses on the domain (`hello@`, `security@`, `privacy@`, `legal@`)

Cloudflare **Email Routing** (free) forwards them to your real inbox:

1. Cloudflare dashboard → your zone → **Email → Email Routing → Enable**.
2. Add destination addresses and verify them.
3. Add custom addresses: `hello@breachbeam.com`, `security@breachbeam.com`,
   `privacy@breachbeam.com`, `legal@breachbeam.com` → forward to your inbox.
4. Cloudflare adds the required MX and TXT records automatically.

The contact page lists those addresses, so set them up before launch (or edit them out).

Spam: the form has a honeypot and per-IP rate limiting. If it ever gets abused, add
Cloudflare Turnstile to the form and verify the token in `functions/api/contact.js`.

### 3. The email breach check (Have I Been Pwned API)

An address cannot be checked with k-anonymity — the breach index is keyed by the address — so
this check is server-side by necessity:

1. Subscribe to the HIBP API at <https://haveibeenpwned.com/API/Key> and copy the key. The
   cheapest tier that includes direct email search is **Core 1**: $5.29/month, or $4.39/month
   billed annually. Its “25 breached addresses / 1 domain” figures are the *domain monitoring*
   allowance, not a cap on email lookups — direct searches are limited by rate (up to 1,000 a
   minute), not by month.
2. Store it as `HIBP_API_KEY` in **both** Production and Preview (secret).
3. Redeploy. `POST /api/email` then returns breach records; without the key it stays a clean 503.

The key never reaches the browser. Requests are limited to five lookups per IP per ten minutes,
addresses are validated and length-capped, and nothing is stored. If you would rather not run
this feature at all, delete `functions/api/email.js`, `email.js` and the `#email-check` section
of `index.html` — the password scanner is unaffected.

---

## Security notes

- **No passwords leave the browser.** Only 5-character SHA-1 prefixes go to the lookup API.
- **No storage.** No cookies, localStorage, IndexedDB, database or blob store.
- **Strict CSP** (`default-src 'none'`) with a single allowed outbound origin.
- **HSTS** for two years with `includeSubDomains; preload`.
- **No third-party scripts, fonts or analytics.**
- Contact-form and HIBP API keys live only as Cloudflare secrets.
- The email check is opt-in, rate limited, and stores nothing; it is the only feature that sends a
  visitor-supplied identifier off-device, and the page and privacy policy say so plainly.

Full detail, including what a website cannot defend against: <https://breachbeam.com/security>.
Report vulnerabilities to `security@breachbeam.com` (see `SECURITY.md`).

---

## Legal pages

Both documents are filled in for the current operator, with no placeholders left:

- **Operator:** Hunter, trading as Breachbeam — sole proprietor, Ohio, United States
- **Governing law:** State of Ohio; total liability cap US $100
- **Contact route:** `privacy@` / `legal@` / `security@` / `hello@` via Cloudflare Email Routing catch-all; no postal address published
- **Coverage:** what is and is not collected, UK/EU GDPR bases and rights, California CCPA/CPRA, processors and transfers, retention, children, changes

They are written carefully but **not lawyer-reviewed**. Before promoting the site:

- [ ] Have an Ohio-licensed lawyer check §11 (liability), §13 (governing law) and the consumer-law carve-outs
- [ ] Appoint an EU/UK representative if you ever target EU/UK users at scale (GDPR Art. 27)
- [ ] Set up DMARC, submit the domain to Google Search Console, add an `og:image`
- [ ] Add a cookie/consent banner **only** if you later add analytics, Turnstile or embeds
- [ ] Check "Breachbeam" for trade mark conflicts in your market

---

## Browser support

Chrome, Edge, Firefox and Safari, desktop and mobile. The scanner needs the Web Crypto API, which
requires a secure context — `https://` in production, `localhost`/`127.0.0.1` in development. Opening
`index.html` from `file://` will not work, by design.

## Licence

Source code: MIT (see `LICENSE`). The Breachbeam name, logo and site copy are not licensed for
reuse. Breach data belongs to Have I Been Pwned; Breachbeam is independent and not affiliated with
it.

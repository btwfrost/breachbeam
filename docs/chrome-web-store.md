# Chrome Web Store submission — Breachbeam Password Generator

The Chrome package is built and ready to upload. This page is the whole submission: what to
upload, what to paste into each dashboard tab, and what to do once it is approved.

Nothing here posts on your behalf. The store listing is a dashboard form that only the account
owner can fill in.

## What is already built

| Artifact | Path | Notes |
| --- | --- | --- |
| Chrome package | `dist/breachbeam-chrome-1.0.0.zip` | 36,850 bytes, 9 files, SHA-256 `98897eff7c3e1927228afb627ab2d5d865113c01925aed9bcec34cf002af6721` |
| Firefox package (AMO) | `dist/breachbeam-firefox-1.0.0.zip` | 36,935 bytes, 9 files, SHA-256 `8e5c9ff416d539aa7cc31153ebe38182cd2bc74375a0dc454342d9188d62738c` |
| Store icon 128×128 | `extension/icons/icon-128.png` | required |
| Screenshot 1 | `extension/screenshots/chrome-password.png` | 1280×800, required size |
| Screenshot 2 | `extension/screenshots/chrome-passphrase.png` | 1280×800 |
| Small promo tile | `extension/screenshots/chrome-promo.png` | 440×280, optional but worth adding |

Rebuild either archive and the images with:

```sh
npm run extension        # both zips, byte-identical between runs
npm run extension:shots  # the 1280x800 screenshots and the promo tile
```

The two zips come from the same `extension/` directory. The Chrome one carries a manifest with
`browser_specific_settings` removed and `minimum_chrome_version: "110"` added, because Chrome
neither reads nor accepts the Gecko block. **Upload the Chrome zip to Chrome and the Firefox zip
to AMO** — they are not interchangeable.

## Before you open the dashboard

1. **Google account.** Use one you want to keep: the account email cannot be changed later.
2. **2-Step Verification on.** The program policies require it for every developer account before
   publishing or updating an item.
3. **Contact email verified.** The dashboard sends a verification link; the submission stays
   blocked until it is confirmed.
4. **$5 one-time registration fee.** Paid once per developer account, not per extension.
5. **Trader declaration.** The EU Digital Services Act makes the store ask every publisher whether
   they are a trader. A personal, non-commercial project is normally a non-trader; a trader's legal
   name and contact details are shown publicly on the listing. Make that call for yourself — Google
   does not decide it for you.
6. **Publisher display name.** It appears under "Offered by" on the listing. "Breachbeam" is the
   obvious choice.

## The submission, screen by screen

### 1. Register the account

Open <https://chrome.google.com/webstore/devconsole/> signed in as the account above. Accept the
developer agreement, complete the account page (publisher name, verified contact email, trader
declaration), then pay the fee. Registration is only available in supported countries.

### 2. Add the item

**Add new item** → upload `dist/breachbeam-chrome-1.0.0.zip`. Nothing is inspected here beyond the
archive: `manifest.json` must sit at the root of the zip, which the packager guarantees. A rejected
upload at this point is almost always a malformed manifest, so read the error instead of retrying.

### 3. Store listing tab

Paste the values in [Listing copy](#listing-copy) below. Upload the store icon, both screenshots
and the promo tile. The dashboard wants the 128×128 icon separately from the manifest icons — use
the same file.

Notes that matter on this tab:

- The **detailed description** must open with what the item does. Reviewers reject listings whose
  description is a wall of keywords, so keep the pasted text as written.
- **Category:** Productivity. That is where the store's password managers sit (Bitwarden, 1Password,
  LastPass); there is no security category to pick.
- **Language:** English (United States), matching the popup.
- **Homepage URL:** `https://breachbeam.com/password-generator`
- **Support URL:** `https://breachbeam.com/contact`
- If the **Official URL** dropdown offers `breachbeam.com`, pick it: the site is already verified in
  Search Console, so the listing gets the verified-publisher treatment.

### 4. Privacy practices tab

This is the tab that decides most reviews for a no-permission extension. Answer it exactly:

**Single purpose description**

> Generates a random password or passphrase inside the toolbar popup and copies it to the clipboard
> when the user asks. It does nothing else.

**Permissions**

The manifest declares no `permissions`, no `host_permissions` and no `optional_permissions`, so the
dashboard has nothing to justify. If a justification field appears anyway, answer: "This extension
requests no permissions."

**Remote code**

Select **No, I am not using remote code.** Every line that runs ships in the archive — `core.js`,
`popup.js`, `wordlist.js` — unminified.

**Data usage**

Leave every data-type checkbox unticked: the extension collects nothing. Then tick the three
certification statements (limited use, no sale or transfer to third parties, no use for
creditworthiness or lending). They are statements about behaviour, not a claim that data exists.

**Privacy policy URL**

`https://breachbeam.com/privacy` — the add-on section is at `/privacy#addon`.

### 5. Distribution tab

- Visibility: **Public**
- Regions: all
- Pricing: free, no in-app purchases
- No trusted testers needed

### 6. Test instructions tab

Optional, but one sentence saves a reviewer a guess:

> Click the toolbar icon. A password is generated on open from `crypto.getRandomValues`.
> "Regenerate" draws a new one, "Copy" writes it to the clipboard. The Passphrase tab draws words
> from the bundled EFF list. No login, no permissions, no network.

### 7. Submit

**Submit for review.** Status moves through *Pending review* → *Published* (or *Rejected* with a
reason). Most extensions are reviewed within a few days; a first submission from a new developer can
take a couple of weeks. If it sits past three weeks, contact developer support rather than
re-uploading.

## Listing copy

**Name** (max 45 characters)

> Breachbeam Password Generator

**Summary** (max 132 characters)

> Random passwords and passphrases, generated inside the popup. No permissions, no network, nothing
> stored.

**Detailed description**

> Random passwords and passphrases, generated offline inside the toolbar popup.
>
> The extension requests no permissions. It cannot read the page you are on, cannot see your tabs,
> history or clipboard, and has nowhere to store anything: no storage permission, no sync, no
> account. Every character comes from `crypto.getRandomValues`, the browser's own cryptographic
> random source, with rejection sampling so no position in the password is biased.
>
> Password mode: 8 to 64 characters from lowercase, uppercase, digits and symbols, with at least one
> character from every class you pick, an optional look-alike filter (I l 1 O 0), and the entropy in
> bits shown under the result.
>
> Passphrase mode: 4 to 10 words drawn one at a time from EFF's 7,776-word list, joined with a
> hyphen, space, dot, underscore or nothing. Six words is about 78 bits and is easier to type on a
> phone than 24 mixed characters.
>
> The word list ships inside the package, so the extension works with the network off. The source is
> MIT licensed and published unminified, and this is the same generator as
> breachbeam.com/password-generator.
>
> Made by Breachbeam, the breach scanner that checks a password list against Pwned Passwords without
> uploading it: passwords are hashed in your browser and only five-character SHA-1 prefixes are
> sent. The popup links to it if you want to check what you already use.

## What reviewers will look at in this build

Everything below is true of the uploaded archive, and is the reason the listing can say "no
permissions" without an asterisk:

- `manifest.json` has no `permissions`, `host_permissions`, `content_scripts`, `background`,
  `web_accessible_resources` or `externally_connectable`.
- No remote code, no `eval`, no `new Function`, no `document.write`, no inline event handlers.
- No storage writes of any kind: no `localStorage`, `sessionStorage`, `indexedDB` or cookies.
- No network calls. The two links in the popup footer open `breachbeam.com` in a normal tab when
  clicked — that is user navigation, not a request the extension makes on its own.
- Clipboard writes happen only from the Copy click, with a select-the-text fallback if the browser
  refuses.
- The popup is keyboard operable with visible focus, and passes axe-core with no violations.

## After approval

1. The listing URL looks like
   `https://chromewebstore.google.com/detail/breachbeam-password-generator/<id>`.
2. Add it where the Firefox link is planned: the note under the generator on
   `password-generator.html`, the add-on card on `firefox.html`, and `docs/promo-pack.md`.
3. Deploy with an explicit Pages deployment, then run `npm run indexnow` so the changed pages are
   resubmitted.
4. Keep the two stores in step: one `manifest.json`, one version. Bump `version` before every
   upload — both stores refuse a re-upload of a version that already exists — then rerun
   `npm run extension` and upload the matching zip to each.

## Ways this submission gets rejected

| Rejection | Cause | Fix |
| --- | --- | --- |
| "Unrecognized manifest key" | uploading the Firefox zip, or hand-editing the manifest | upload `dist/breachbeam-chrome-1.0.0.zip` as built |
| "Incomplete listing" | blank description, missing icon or screenshot | all three are in `extension/` and `extension/screenshots/` |
| "Misleading metadata" | claiming a capability the build does not have | every claim above is checkable in the archive |
| "Keyword spam" | stuffing "password generator free secure" into the description | paste the copy above unchanged |
| "Remote code" | any `eval`, CDN script or fetched script | none exist; answer No on the privacy tab |
| "Version already exists" | re-uploading 1.0.0 after an edit | bump `version`, rebuild, upload |

# Promo pack — Firefox add-on + site

Copy for the places that actually send traffic. Everything here needs a human to post it; nothing
in this repository posts on your behalf. Keep the facts identical to
[launch-kit.md](launch-kit.md): no upload, k-anonymity, MIT source, no account.

The add-on is live: <https://addons.mozilla.org/firefox/addon/breachbeam-password-generator/>.

## The assets to attach

| Asset | Path | Use |
| --- | --- | --- |
| Mark (SVG) | `assets/favicon.svg` | anywhere a vector is accepted |
| Logo lockup (SVG) | `assets/logo.svg` | headers, press, README |
| App icon 512 | `assets/icon-512.png` | store listings, press kit |
| Add-on icons | `extension/icons/icon-{48,96,128}.png` | AMO reads these from the manifest |
| Add-on screenshots | `extension/screenshots/*.png` | AMO listing, social posts |
| Site card | `assets/og.jpg` (1200×630) | link previews |
| Share card | in-page "Share result" | per-scan social image |

## One-liners

- **Add-on:** Random passwords, zero permissions. Breachbeam's generator for Firefox.
- **Site:** Check 5,000 passwords against 900 million leaked ones without uploading a single one.
- **Both:** The security tool that shows you exactly what leaves your browser.

## Listing text

The AMO name, summary, description, category, tags and reviewer notes live in
[`extension/README.md`](../extension/README.md). Paste them from there so the store and the repo
cannot drift.

## Social posts

**X / Mastodon (short):**

> New Firefox add-on: Breachbeam Password Generator.
> Random passwords and passphrases, generated offline in the popup.
> No permissions. No network. Nothing stored.
> Free, MIT source: https://addons.mozilla.org/firefox/addon/breachbeam-password-generator/

**X / Mastodon (thread opener, longer):**

> Most password generators ask for permissions they do not need. This one asks for none.
> No tabs, no host access, no storage, no network. If it did anything, you could see it in the
> manifest — it is twelve lines long.
> https://addons.mozilla.org/firefox/addon/breachbeam-password-generator/

**Reddit — r/firefox (follow the subreddit's self-promo rules; answer questions in the thread):**

> **I built a password generator add-on that requests zero permissions**
>
> It generates passwords (8–64 chars, all four classes, look-alike filter) and passphrases
> (EFF's 7,776-word list, 4–10 words) with `crypto.getRandomValues`, entirely in the popup.
>
> The manifest has no `permissions` key at all: it cannot read pages, cannot call out, cannot
> store anything. The whole add-on is ~36 KB including the wordlist, and the source is MIT.
>
> It is from Breachbeam, the breach scanner that hashes passwords locally and only sends
> five-character SHA-1 prefixes. Happy to answer anything about the rejection sampling or the
> k-anonymity side.

**Hacker News (comment on a breach/password thread, not a standalone ad):**

> Related: I built a generator whose selling point is the permission list — none. Manifest V3,
> no host permissions, no storage, no network. Passwords come from `crypto.getRandomValues` with
> rejection sampling; passphrases draw one word at a time from EFF's 7,776-word list.
> https://breachbeam.com/password-generator

## Product Hunt / directories

- **Tagline:** Random passwords with zero browser permissions.
- **First comment:** what it does, why no permissions is the feature, the scanner behind it, and
  the MIT repo link.
- Submit to: AMO, alternativeto.net, Product Hunt, Privacy Guides community (only if it meets
  their criteria — do not spam it), r/privacytoolsIO (read the rules first).

## Where the link goes

The listing is live at
<https://addons.mozilla.org/firefox/addon/breachbeam-password-generator/> (approved 5 December
2026). The link is placed in `password-generator.html` after the generator note, and `firefox.html`
carries the install button:

```html
<p class="micro">
  The same generator ships as a
  <a href="https://addons.mozilla.org/firefox/addon/breachbeam-password-generator/">Firefox add-on</a>
  — <a href="/firefox">no permissions, nothing collected</a>.
</p>
```

The site footer still points at `/firefox` rather than the store, so every page of the site keeps one
internal link to the add-on page, and the store is one click further on.

## Launch sequence

1. ~~Publish on AMO and confirm the listing renders.~~ Done: the listing loads, version 1.0.0 is
   signed and public, and the install button on `/firefox` opens it.
2. ~~Add the store link to the generator page and deploy.~~ Done. Still worth doing: install from
   the store page in a clean Firefox profile and confirm the toolbar icon and the popup.
3. Post the short version on X/Mastodon with the popup screenshot.
4. Post to r/firefox and answer comments for the first day.
5. Submit to AlternativeTo with the permission-free angle as the differentiator.
6. Only after the add-on has a few reviews, pitch a "privacy tools" roundup blog or newsletter.

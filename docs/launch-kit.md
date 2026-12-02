# Launch kit

The site is indexed-but-not-ranked, which is the normal state for a new domain with no
inbound links. On-page work cannot fix that; links can. This file is the material for
earning them, written so that each post is a real contribution rather than an advert —
the communities below remove the second kind within minutes.

Everything here needs a human to post it. Nothing in this repository posts on your behalf,
and it should not.

---

## One-line positioning

> Breachbeam checks passwords against 900 million leaked ones without uploading them, and
> shows exactly what leaves your browser.

The interesting fact is not "another breach checker". It is the **architecture**: k-anonymity
on the password side, a single unlogged HIBP call on the email side, no accounts, no cookies,
MIT source published. Lead with that; the tool is the proof, not the pitch.

## Facts to quote (keep these accurate)

- Passwords are hashed with SHA-1 **in the tab**; only the first 5 characters of each hash are
  sent, to the Pwned Passwords range API. The same mechanism Firefox, 1Password and Bitwarden use.
- Email checks are the only server-side lookup; the address goes to HIBP and back, and is not
  logged, cached or stored.
- No account, no cookie, no tracking pixel; cookieless aggregate page views only (Cloudflare Web
  Analytics), and Turnstile on the forms.
- Source: MIT, <https://github.com/btwfrost/breachbeam>.
- Limits, stated honestly: 5,000 passwords per scan, 2 MB per file, 5 API calls per 10 minutes.

## Show HN

**Title:** Show HN: Breachbeam – check passwords against breaches without uploading them

**Body:**

> I wanted a way to check a whole password manager export, and every tool I found wanted the
> list uploaded to a server first — which is a strange thing to do with your entire credential set.
>
> Breachbeam hashes the passwords in the browser and asks the Pwned Passwords range API for
> five-character hash prefixes only, so the server never sees a password or even a full hash.
> Results show breach counts, reuse inside your own list, common-password hits and a rough
> strength score, with a redacted CSV export.
>
> The email check (is this address in a breach?) does need a server, because the breach index is
> keyed by account. That call is a single HIBP request with no logging — the code is in
> functions/api/email.js if you want to check that claim rather than trust it.
>
> Plain HTML/CSS/JS, no build step, MIT licensed: https://github.com/btwfrost/breachbeam
>
> What I'd like feedback on: the k-anonymity path is standard, but the bulk-list UX (parsing,
> 5,000-entry cap, result triage) is my own design and I suspect it is wrong for people with
> bigger lists than mine.

Post on a weekday morning US time, then **stay in the thread for two hours**. Answer criticism
with specifics; "good point, the code is here" beats defending.

## Reddit

r/privacy and r/cybersecurity both ban drive-by self-promotion. Read each sub's rules the day
you post, and post as a person answering a question, not as a founder announcing.

**r/privacy** — angle: the architecture, not the product.

> I got annoyed that "check if your password leaked" means uploading your password list, so I
> built a version that hashes locally and only ever sends 5-character hash prefixes. Wrote up the
> tradeoffs — including where k-anonymity does *not* apply (email checks) and why that one still
> requires a server call.
>
> Code: ... Site: ...
>
> Happy to answer questions about what leaves the browser and what doesn't.

**r/cybersecurity** — angle: the abuse surface of a free breach-checker.

> Notes from building a k-anonymity password checker: the hard part isn't the hashing, it's
> everything around it — rate limiting a free HIBP quota, Turnstile on the two paid endpoints,
> and not becoming an email-enumeration oracle. Here's what I ended up with, comments welcome.

That second angle is the one that gets upvoted: it teaches something and invites expert critique.

## Smaller, higher-conversion targets

| Where | What to submit | Notes |
| --- | --- | --- |
| [AlternativeTo](https://alternativeto.net/) | List as an alternative to "Have I Been Pwned" and password managers' breach reports | Free listing, ranks in search almost immediately |
| [Privacy Guides community](https://discuss.privacyguides.net/) | A thread in the project showcase category, with the threat-model caveats stated | Honest limitations get a better reception than marketing |
| [Awesome Privacy](https://github.com/pluja/awesome-privacy) | Pull request adding the tool under password managers / breach checks | A merged PR is a real link from a high-authority repo |
| [Lobsters](https://lobste.rs/) | The technical write-up, not the homepage | Needs an invite; submit the k-anonymity explainer |
| [Product Hunt](https://www.producthunt.com/) | Launch with the "no upload" hook | Low SEO value now, decent referral traffic |
| [Indie Hackers](https://www.indiehackers.com/) | Build story: "shipping a zero-dependency security tool" | The build story travels further than the tool |
| HIBP's own ecosystem | Do not ask Troy Hunt to list you; link to Pwned Passwords properly and let people find you | Unsolicited asks burn the one relationship that matters |

## Writing that earns links by itself

Two of the notes are written to be cited rather than read once:

- [What k-anonymity is, and why it matters](/blog/what-is-k-anonymity) — the explainer a
  journalist links to when covering a breach.
- [Have I Been Pwned alternatives](/blog/have-i-been-pwned-alternatives) — honest comparison
  pages get linked by the communities that argue about them.

When you publish a post that answers a question people actually search, reply to the old
Reddit/Stack Exchange threads that asked it — with the answer in the comment, and the link as
a footnote. Comments that only contain a link get removed.

## Cadence

1. **Week 1** — AlternativeTo, Awesome Privacy PR, one careful Reddit post. Measure referrals in
   Cloudflare Web Analytics (it reports referrers; cookieless and aggregate-only).
2. **Week 2** — Show HN, only after the site has survived a week of real traffic.
3. **Week 3+** — one new note every two weeks, each answering a question from the contact form or
   a search query in Search Console. That loop is the only sustainable content engine here.

## What not to do

- Do not buy links, use link exchanges, or submit to auto-approve "directory" farms. They are
  detectable and they undo the work.
- Do not post the same text to five subreddits; it reads as spam and gets accounts banned.
- Do not write posts with an LLM and publish them unreviewed. Google's scaled-content policy
  exists for exactly that, and the README says the same thing for the same reason.
- Do not ask for upvotes, anywhere. It is the fastest way to be removed.

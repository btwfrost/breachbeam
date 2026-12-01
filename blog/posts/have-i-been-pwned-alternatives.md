---
title: Have I Been Pwned alternatives, and when each one actually fits
seoTitle: Have I Been Pwned alternatives compared
description: Most “alternatives” to Have I Been Pwned are the same data behind a different logo. Here is what each option really does, and which one to use.
date: 2026-11-28
tag: Guidance
---

Search for alternatives to Have I Been Pwned and you will find a hundred pages, most of them affiliate lists, many of them describing the same underlying database under a different logo. That is worth knowing before you hand an address to a site you have never heard of.

The honest summary: for private individuals, there is one dataset and a handful of front doors to it. For businesses and investigators, there are genuinely different products with different jobs.

## What the free options actually are

**Have I Been Pwned (HIBP)** is the reference implementation, run by Troy Hunt since 2013. It does two separate things that are easy to confuse:

- **Breached account lookup** — *is this email address in a breach?* Requires the address to be sent to a server, because the index is keyed by account. The public site is free; the API costs a small monthly fee and charges per lookup.
- **Pwned Passwords** — *has this password appeared in a breach?* Answered with k-anonymity: you send five characters of a SHA-1 hash and get back every matching suffix. Free, no key, no rate limit worth worrying about, and the server never learns the password.

**Firefox Monitor** is HIBP's data with Mozilla's interface. Signing in with a Firefox account gets you an alert when a new breach includes your address. It is a legitimate front door, not a competitor.

**Your browser and password manager** increasingly embed the same check. Chrome's password manager and Safari's security recommendations compare saved credentials against breach data locally; 1Password's Watchtower and Bitwarden's data-breach report do the same through the Pwned Passwords range API. If you already use one of them, you already have this feature — it is worth turning on before you go looking for a new service.

The practical consequence: **if you are an individual checking your own address or your own passwords, you do not need an alternative. You need one of these front doors.** Adding a third-party site to the chain only adds a party that now knows your address.

## Where a different tool is the right answer

There are real cases where HIBP's scope is not enough.

**You need the actual breach contents, not a count.** HIBP tells you that `you@example.com` appeared in a breach and which fields were exposed. It does not give you the leaked row. Services like DeHashed and Intelligence X index leaked corpora and let investigators search for a domain, an address or a hash. They are paid, and they are built for incident response, law enforcement and security research rather than personal use. Using one to look up your own address is legitimate; using one to look up someone else's is a privacy problem with legal edges.

**You are defending a company.** Enterprise breach-notification services (SpyCloud, Constella, Enzoic and similar) monitor for employee credentials in criminal markets and infostealer logs, which is a different and faster-moving corpus than public breach dumps. They integrate with Active Directory or an identity provider so that a matched credential can force a password reset. That is a real product with a real price; nothing free does it.

**You want to know about stealer malware specifically.** Modern account takeovers increasingly come from infostealer logs — malware that scrapes saved passwords from a browser — rather than from old website breaches. Those logs circulate on criminal forums and are not in HIBP. If you suspect an infostealer, the answer is not a lookup service; it is reimaging the machine and rotating every credential that was stored on it.

## The rule that keeps you safe whichever you pick

Whatever tool you use, apply the same test:

1. **Does the check require the secret?** A password check that asks you to paste the password is either doing it in your browser (fine) or lying about how it works (not fine). Hash-prefix checks are the honest version.
2. **Is the site the actual data owner, or a reseller?** A reseller that shows HIBP results is harmless if it is competent and honest, and a liability if it is neither. Free email lookups cost money to run; if a site offers unlimited ones with no business model, you are the product.
3. **What does it store?** An address you check is a fact about you. A service that keeps a searchable history of the addresses you looked up has built a profile. Ours does neither: the [email check](/#email-form) passes the address to HIBP and back, with no database, no log of addresses and no cache.

## What we do, and why

This site is deliberately narrow. Passwords are checked in your browser, with only hash prefixes sent — the same free range API that Firefox, 1Password and Bitwarden use. Email addresses are checked server-side because they have to be, through a single HIBP call with no storage in between, gated by a bot challenge and rate limits so the quota cannot be farmed.

If an alternative does more than that for you — enterprise monitoring, leaked-corpus search, identity-provider integration — use it. If it does the same thing behind a nicer logo, you have added a middleman and learned nothing.

---
title: How to read a breach notification email, and spot a fake one
seoTitle: How to read a breach notification email
description: Real breach notices and phishing emails look almost identical. Five checks that separate them, and what a legitimate notice should always tell you.
date: 2026-11-22
tag: Guidance
---

A breach notification is the one email where a company admits something went wrong and asks you to act. That makes it the perfect phishing template: the urgency is plausible, the request is plausible, and for once you are expecting to hear from them.

The result is that "we had a breach, click here to secure your account" is simultaneously a real message from a real company and the most common phishing lure of the last decade. Here is how to tell them apart without guessing.

## Check one: does the link go to the company's own domain?

Not the display name, not the logo, not the sender name — the domain after the `@` in the address, and the domain in the link.

- A real notice from a bank links to the bank's domain, usually a plain information page, and usually does **not** ask you to log in from the email.
- Phishing links to a lookalike: `paypa1.com`, `apple-id-verify.net`, `microsoft-support.co`. Also watch for subdomains that push the brand left: `apple.com.security-check.example.net` is `example.net`.
- Hover or long-press the link before tapping. On a phone, the destination appears in a preview; if it does not, do not tap.

The strongest version of this check: **close the email and type the company's domain yourself.** If the notice is real, the same warning will be on their site or status page, and you can log in from a bookmark instead of a link.

## Check two: is it asking for something a breach notice would never need?

A legitimate notice tells you what happened. It does not need your password, your full card number, a one-time code, or a "verification" of your identity by email.

- **Password requests are always fake.** No competent company asks for your password, ever, in any context.
- **One-time codes are always fake.** If a page asks you to read back a code that arrived by SMS, someone is completing a login with your code.
- **Card details in a breach email are always fake.** The breach already happened; there is nothing to refund by entering a card.
- **Attachments are nearly always fake.** Real notices link to a page. An attached "breach report.pdf" or `.html` file is a delivery mechanism, not information.

## Check three: does it contain the specifics?

Real notices are specific because the company has an obligation to be. A genuine one will name, at minimum:

- what kind of data was involved (email addresses, hashed passwords, card numbers, addresses, health data);
- roughly when the incident happened and when it was discovered;
- what the company has done — forced password resets, revoked sessions, notified regulators;
- what they are asking you to do, and how to contact them if you have questions.

Vague phrasing — "your account may have been compromised, click to verify" — with no dates, no data categories and no reference number is a strong signal that nobody had to write it carefully.

## Check four: is the timing plausible?

Real breaches follow a rhythm: discovery, investigation, notification, usually weeks apart. Phishing follows yours: it arrives when you are most likely to act without thinking — after a real breach has been in the news, at the end of a month, or right after you signed up for something.

If a notice arrives minutes after a public breach story, that is not proof of anything, but it is a reason to slow down. Attackers read the news too, and a well-timed fake is worth more than a thousand untimed ones.

## Check five: verify the claim independently

This is the only check that cannot be faked, and it takes thirty seconds.

1. Go to the company's site by typing the domain, or from a bookmark.
2. Look for a security notice, status page or help-centre article.
3. Search for the company plus "breach" and see whether reputable outlets reported it.
4. Check whether your address actually appears in a published breach. That is [a lookup on this site](/#email-form) — it queries the public breach catalogue directly and tells you which breaches, if any, include that address.

If the email says you were in a breach and the catalogue has no record of it, either the breach is very new (notifications often beat public indexing by days) or the email is fake. Either way, the safe action is the same: log in from a bookmark, change the password if you have not already, and ignore the link.

## What to do when the notice is real

Real notices are common and usually boring. The standard response, in order:

1. Change the password at the site, using a generated one — not a variation of the old one. The [generator](/password-generator) runs locally.
2. Change it anywhere else you used the same password. One leaked site becomes five compromised accounts through [reuse](/blog/why-reused-passwords-get-breached).
3. Turn on two-factor authentication, and prefer an authenticator app or a hardware key over SMS.
4. If the breach included card data, ask the issuer for a replacement card rather than watching the statement.
5. If it included identity documents, read [what to do after a data breach](/blog/what-to-do-after-a-data-breach) — the recovery steps there are longer and worth doing properly.

## The habit that makes all of this easier

Assume the email is a phishing attempt and verify from the outside. That single rule costs you thirty seconds per notice and removes the entire category of risk, because the verification path — type the domain, log in from a bookmark, check the breach catalogue — is exactly the same whether the email was real or fake.

You are not trying to become good at spotting fakes. You are trying to make spotting them unnecessary.

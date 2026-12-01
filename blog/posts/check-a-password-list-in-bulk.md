---
title: How to check a whole password list in bulk, without uploading it
seoTitle: How to check a password list in bulk
description: A single password check is easy. Four hundred of them is a data-handling problem. Here is how to check a list locally and what to do with the results.
date: 2026-12-01
tag: Guidance
---

Checking one password is a ten-second job. Checking the four hundred scattered through your password manager, your notes app and the spreadsheet called `logins-final-FINAL.xlsx` is a different task, and it is mostly a data-handling problem rather than a security one.

The obvious approach — paste the list into a website — creates the exact problem you are trying to solve. You would be handing a stranger a complete, accurate inventory of every account you own, usually over a connection and a database you cannot inspect.

This is the workflow that avoids that.

## Decide what a password check can and cannot tell you

A breach check answers one question: has this exact string appeared in a publicly known breach dump? It says nothing about whether anyone has used it against *your* accounts. A password can be clean and still be the password on an account that was keylogged yesterday.

So a bulk check is a triage tool. It sorts a long list into "must change today" and "fine for now", and it is worth doing precisely because the second group is usually much larger than people expect.

## Keep the file local and hash it in the browser

The safe pattern is the one the scanner on the front page uses: the list never leaves your machine, and the only thing that touches the network is a five-character fragment of each password's SHA-1 hash.

That fragment is not reversible and it matches thousands of other passwords, which is why the lookup can be answered without the server ever learning what it was asked about. It is the same k-anonymity trick used by [Have I Been Pwned's Pwned Passwords range API](https://haveibeenpwned.com/API/v3#PwnedPasswords), explained in more detail in [what k-anonymity actually protects](/blog/what-is-k-anonymity).

Practically, that means:

- the list is parsed and hashed inside the tab, with the Web Crypto API;
- only hash prefixes are requested, at most a handful at a time;
- nothing is stored, and closing the tab removes everything.

## Format the list so nothing gets misread

The parser accepts plain text and delimited exports. A few rules prevent the usual mistakes:

1. **One password per line** for plain lists. Blank lines and `#` comments are ignored.
2. **Delimited exports** — CSV, TSV or semicolon — are detected automatically when most lines share a delimiter. The *last* column is treated as the password and earlier columns become a label, so `jane@example.com,hunter2` shows up as *hunter2* tagged with the account.
3. **Quote fields that contain the delimiter.** `"smith, jane",hunter2` is parsed correctly; an unquoted comma inside a password is not.
4. **Keep it under 2 MB and 1,000 passwords.** Beyond that the scan is split, and the page now says so instead of quietly checking the first thousand.

If your source is a password manager export, the last column is usually the password and the first is the item name — which is exactly the shape the parser expects. That case gets its own walkthrough in [auditing a password manager export](/blog/audit-a-password-manager-export).

## Read the results in the right order

The table sorts by severity, and the order is deliberate:

- **Widely leaked** — the password appears in breach data tens of thousands of times or more. These are the ones to change first, because they are already in every cracking wordlist and credential-stuffing tool.
- **Exposed** — it appears in a breach, but rarely. Still a change.
- **Reused** — the same string appears more than once in your own list. This is the multiplier that turns one leaked site into five compromised accounts; [reuse is why breaches cascade](/blog/why-reused-passwords-get-breached).
- **Weak** — not breached yet, but short or low-entropy enough that it will be soon.
- **Clear** — not in any known breach. That is not a clean bill of health; it means no public dump contains it.

The percentage at the top is the share of the list that appears in breach data. It is a blunt number, but a useful one: if it is above a quarter, the problem is not three passwords, it is the habit that produced them.

## Then change things in the right order too

Work top to bottom and stop when the list is done — not when you are bored. For each password that has to go:

1. Change it at the site, and change it *after* checking that the site's login page is the real one. A breach email is a popular moment to phish.
2. Use a generated password, not a variation of the old one. Appending `2026` to a leaked password does not survive a modern cracking rig for long; [length beats cleverness](/blog/how-long-should-a-password-be).
3. Turn on two-factor authentication while you are in the account settings. It is the only control that keeps working when a password leaks again.
4. If the password was reused, change it everywhere it was reused, not just where it leaked.

For step 2 the [password generator](/password-generator) runs entirely in the browser and uses `crypto.getRandomValues`, so the output is not predictable and is never transmitted.

## What a bulk check will not do

It will not tell you about a breach that has not been published, an infostealer log that has not surfaced, or a password that was guessed rather than dumped. It also will not notice that the email address tied to an account was in a breach — that is a different lookup, and it is on the [front page](/), because it needs a server-side call to the breach catalogue.

Treat the scan as a filter, not a verdict. A list that comes back 100% clear means your passwords have not been published yet. It does not mean they are good.

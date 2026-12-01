---
title: What to do in the first hour after a data breach
description: A short, ordered checklist for the hour after you learn one of your accounts was breached — what to change first, what 2FA actually helps, and what to ignore.
date: 2026-11-22
tag: Response
---

You get the email: a service you use has been breached. Or you read about it on the news and realise you have an account. Either way, the next sixty minutes matter more than the next sixty days, because attackers work through stolen credentials automatically and fast.

Here is the order that makes sense, and why.

## 1. Change the password on the breached site first

Not everywhere. Start with the site that was breached, because that is the credential that is definitely in someone's hands.

If the service is down or has disabled logins, do it the moment it comes back and set a reminder — a breach announcement typically starts a window where password resets are free of rate limits and attackers are already trying the leaked credentials against the login form.

## 2. Then change every place you reused it

This is the step people skip, and it is the one that actually matters. Attackers do not need to be clever; they take the email and password pair from the breach and try it against Gmail, Outlook, Amazon, Steam, your bank, your hosting provider — thousands of sites, in sequence, with a success rate high enough to make it profitable.

Search your password manager for the old password. Every match is urgent. While you are there, replace it with something unique — generated, not invented — so this cannot happen twice from the same pair.

## 3. Secure the email account above everything else

Your email is the master key. Password resets for every other service land there. If an attacker gets into it, they can reset everything else and lock you out in order.

- Change the email password to something long and unique.
- Turn on two-factor authentication, and prefer an authenticator app or a passkey over SMS.
- Check the recovery address and phone number — if either was changed, you have an active intruder, not just a leak.
- Sign out of all sessions ("log out of all devices") so any token already stolen stops working.

## 4. Turn on 2FA where it is missing

Two-factor authentication does not stop a password from leaking; it stops the leaked password from being enough. Priority order: email, banking, password manager, cloud storage, social accounts, then everything else.

Hardware keys and passkeys beat authenticator codes, which beat SMS. SMS is still far better than nothing, but it is the weakest link because SIM swapping is a real attack.

## 5. Check what the account already did

In this order: active sessions and devices, recent security emails, payment methods, forwarding rules, API keys, connected apps.

Forwarding rules are the quiet one. An attacker who gets into a mailbox often adds a rule that forwards password-reset emails to themselves and deletes the originals. It survives a password change until someone looks.

## 6. Watch for the follow-up phishing

Breach data is often used for a second, more convincing attack: an email that quotes the breached service, your real name, and the fact that you have an account there. It may threaten to publish something, or ask you to "confirm" your password to secure the account.

No legitimate service asks for your password by email. Ever. If a message creates urgency and asks you to log in, navigate to the site yourself instead of clicking.

## 7. Decide about the account itself

If the breached service is something you no longer use, close it. An account you don't need is a liability with no upside — and account deletion is usually a settings page, not an email to support.

## What not to bother with

- **Paying for "dark web monitoring"** that duplicates what a free breach check already tells you.
- **Changing every password in a panic**, including ones that were unique and not in the breach. Change what is exposed; leave the rest.
- **Adding a symbol to the old password.** `Summer2026!` → `Summer2026!!` is not a new password, it is the old one with a suffix. Cracking tools try suffixes first.

## Do the check once, calmly

Before any of this, it helps to know which of your passwords are actually public. [Paste your list into the scanner](/): it hashes each password in the browser, sends only a five-character prefix to the breach database, and shows you which entries are already known — including the duplicates that turn one breach into many.

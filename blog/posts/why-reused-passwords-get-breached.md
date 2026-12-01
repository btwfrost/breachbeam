---
title: Why one strong reused password is still a breach waiting to happen
description: Credential stuffing does not crack your password, it just needs it to exist twice. Why "strong but reused" is the worst of both worlds.
seoTitle: Why one reused password breaks everything
date: 2026-11-03
tag: Attacks
---

A password can be genuinely strong — 20 random characters, nothing in any wordlist, not in any breach at the time you checked — and still be the reason ten of your accounts fall in one afternoon.

The attack that does it is not clever. It is boring, automated, and extremely effective: **credential stuffing**.

## What the attack looks like

1. A site you use is breached. The attacker gets a list of email addresses and passwords — often plaintext, because plenty of sites still store them badly.
2. The list is loaded into a tool. The tool tries each pair against a target site: Gmail, Amazon, Steam, a bank, a crypto exchange, an airline.
3. Most attempts fail, because most people do not reuse the same password everywhere.
4. Some succeed. Those go into a shorter list, which is sold separately at a much higher price than the original dump.

There is no cracking involved. No guessing, no hash-cracking rig, no computation that a strong password would defeat. The password is simply correct, because you set the same one on both sites.

This is why "my password is strong" is the wrong question. The relevant question is **"is this password used anywhere else?"**

## The numbers behind it

Public breach analyses repeatedly find that a large minority of people reuse passwords across accounts — commonly cited figures land between 40% and 65%, and reuse is highest for accounts people consider low-value. That is precisely the problem: the "low-value" forum whose database is dumped in plaintext shares a password with the email account that can reset everything else.

Attackers also know which sites are worth trying. Email providers and cloud storage first, because access there cascades into password resets everywhere else.

## Why a password manager fixes it

Not because managers generate strong passwords — that's the side benefit. The mechanism that matters is that **you stop knowing your passwords**. If you don't know the password to a site, you can't reuse it, and you can't be tempted to "just use the same one, it's only a forum".

The master password is one password you do memorise, so it needs to be both strong and used exactly once — nowhere else, ever. A six-word generated passphrase is a good fit.

## What to do if you don't want a manager

If a manager is genuinely not going to happen, the minimum viable strategy is:

- **Unique passwords for the five accounts that matter**: email, banking, the password manager (if any), your main cloud account, your phone's Apple/Google account.
- **Two-factor authentication on those five**, so a leaked password is not sufficient.
- **Occasional checks** of everything else, so you find out about reuse before an attacker does.

It's worse than a manager and better than nothing. The five-account list changes the risk profile far more than strengthening a random forum password does.

## Finding reuse in your own list

You do not need a breach to find reuse. If you have an export of passwords — from a manager, a browser, or a spreadsheet you have been keeping since 2011 — duplicates in that list are visible immediately, and they are the pattern that turns one breach into many.

[Breachbeam's scanner](/) reads the file in the browser, flags duplicates, and checks each password against 900 million leaked ones using a five-character hash prefix. Nothing is uploaded, nothing is stored. What you get back is a list of the passwords that are already public and the ones you have used more than once — which is the whole of the credential-stuffing risk, in two columns.

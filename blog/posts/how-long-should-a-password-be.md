---
title: How long should a password be in 2026?
description: Length beats complexity, but most advice stops at "make it longer". Here is where the actual numbers come from — entropy, search space, and the point where adding characters stops helping.
date: 2026-11-27
tag: Guidance
---

"Use at least eight characters, with uppercase, lowercase, a number and a symbol" is advice that survived for twenty years and is now mostly wrong. Not because the rules are dangerous, but because they produce passwords that are hard for humans and easy for machines — `Password1!` satisfies every rule and is broken in milliseconds.

The number that matters is not the length. It is **entropy**: how many guesses an attacker needs.

## Entropy in one paragraph

A password drawn at random from a set of possibilities has `log₂(possibilities)` bits of entropy. Pick 12 characters from the 26 lowercase letters and you have 26¹² ≈ 9.5×10¹⁶ combinations, about **56 bits**. Pick 8 from the full 94 printable ASCII characters and you get 94⁸ ≈ 6×10¹⁵, about **52 bits** — and those 8 characters are much harder to remember.

Doubling the possibilities adds one bit. Adding one character to a 26-letter alphabet multiplies the space by 26, which is **4.7 bits** — far more than switching from lowercase to full ASCII gains you at the same length.

That is the whole argument: **length is the cheapest entropy per character**, and it is the only thing that keeps working as hardware gets faster.

## What the standards actually say

NIST's digital identity guidance (SP 800-63B) stopped recommending composition rules and periodic forced rotation years ago. What it asks for now:

- a minimum of 8 characters, with 15 preferred when there is no second factor;
- a maximum length of at least 64 characters, so passphrases are possible;
- screening against known-breached password lists;
- no composition requirements, no expiry, no "security questions".

The reasoning is behavioural. Forced complexity makes people write passwords down and increment them (`Summer2025!` → `Summer2026!`). Screening against a breach list catches the actual failure mode.

## Practical targets

For a password you have to type and remember, aim for:

- **16+ characters** if it is randomly generated;
- **5+ words** if it is a passphrase;
- **20+ characters** for anything protecting money, email or a password manager master password.

For a password a machine types for you, length costs nothing. Use 24 characters — [the generator](/password-generator) defaults to that — and never think about it again.

## The trap: patterns disguised as randomness

Entropy only counts if the choices are actually random. `Tr0ub4dor&3` looks complicated; it is a dictionary word with predictable substitutions, and cracking tools have rules for exactly those. `Summer2026!` has maybe 20 bits in practice, whatever its length suggests.

The same applies to passphrases built from a quote, a lyric or a sentence you like. If the words come from a known text, the phrase is one of a few million, not one of a few trillion. Pick words at random from a list, or let something random do it.

## Where length still loses

Two cases:

- **Length limits.** Some sites truncate at 16 or 20 characters. Check what actually gets set; a 40-character passphrase silently cut to 16 is weaker than you think.
- **Reuse.** A 30-character password reused across twelve sites is one breach away from being twelve compromised accounts. Length cannot fix reuse — only a unique password per site can.

## The short version

Pick a password length that gives you 70+ bits: 16 random characters, or five random words. Let a generator pick it, keep it in a password manager, and check it once against a breach list. Everything else — symbol counts, expiry dates, "must contain a number" — is theatre that makes the password worse to use and barely better to attack.

If you want to know whether what you have now has already leaked, [scan your list](/): it is hashed in the browser and never uploaded.

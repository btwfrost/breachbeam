---
title: How to audit a password manager export without leaking it twice
seoTitle: Audit a password manager export safely
description: A vault export is the single most dangerous file you own: every password you have, in plain text. Here is how to audit one and get rid of it properly.
date: 2026-11-25
tag: Guidance
---

A password manager export is a plain-text file containing every credential you own, usually unencrypted, usually with the account names attached. It is the most valuable file on your computer and the one most likely to end up in a Downloads folder for six months.

Auditing that file is worth doing — it is how you find the reused and already-leaked passwords hiding in a vault of two hundred entries. Doing it carelessly is how people turn a vault into a leak. When you are ready to run the check, [the vault audit scanner](/vault-audit) reads those exports in the browser and flags what failed — the mechanics of doing it safely stay in this guide.

## Before you export

Three things to settle first, because they change what you do with the file afterwards.

**Where will it live?** An encrypted disk is the minimum. A dedicated temporary directory is better. A synced folder — Desktop, Documents, anything under OneDrive, iCloud or Dropbox — is the worst possible choice, because the whole point is that this file should not propagate.

**Who else can read this machine?** If the answer is "nobody", fine. If a housemate, a shared work profile or a remote-access tool is in play, do the audit somewhere else.

**Do you have a backup of the vault itself?** An export is not a backup. Deleting the vault after exporting is a common and unrecoverable mistake.

## What a good audit looks like

You are looking for four things, in this order of severity.

**1. Passwords that are already in a breach.** This is the headline check and the one a vault UI cannot do for you. Import the export into a tool that hashes locally — ours does it in the tab — and see which entries come back as widely leaked. Expect more than you think: a vault built up since 2011 contains passwords from sites that were breached in 2014 and never told anyone.

**2. Reuse, including near-reuse.** Exact duplicates are easy. The dangerous ones are variations: `Spring2023!` and `Spring2024!` on two different banks. A bulk check will not flag those as reuse, because they are not identical — but a cracking rig treats them as one guess plus a rule. If you find yourself editing a prefix or a year, that account needs a real password.

**3. Accounts that should have been closed.** Half of a long-standing vault is usually dead accounts on services that no longer exist. A dead account with a live password is still a credential pair in someone's database; close it rather than rotating it.

**4. Missing second factors.** The audit's second output is a list of accounts without 2FA, not a list of passwords. That list is the more valuable one.

## The mechanics that people get wrong

**Do not paste the export into a website.** Most "password strength checkers" accept uploads. You have just handed a stranger your entire credential set, and there is no way to verify what happened to it afterwards. The only acceptable version is a tool that processes the file in the browser and sends hash prefixes at most — [the scanner here](/), for example, or [a local script you wrote yourself](https://haveibeenpwned.com/API/v3#PwnedPasswords).

**Do not email it to yourself or put it in a note.** Email is stored, indexed and backed up by at least two companies. "Notes to self" are among the first things an attacker reads.

**Do not keep the export after the audit.** The most common failure is not a hack; it is a `1password-export.csv` still sitting in Downloads two years later, found by malware that scrapes exactly that filename.

## Deleting it properly

Deleting a file does not erase the bytes. On an SSD with wear levelling, overwriting is unreliable too, because the controller decides where data physically goes. What actually works:

- Delete the file, then empty the trash.
- If the disk is encrypted (FileVault, BitLocker, LUKS), the ciphertext of the deleted file is useless without the key — deleting is genuinely enough, provided the key is not sitting on the same unlocked machine.
- If the disk is not encrypted, treat the file as still recoverable and rotate the passwords that were in it, or at minimum the ones that mattered. Encryption is the control here, not the delete.
- Check for copies: the browser's downloads list, your editor's recent files, temporary files, and any backup that ran between export and delete. This is the step people skip.

## Then close the loop

An audit that ends with a CSV deleted and nothing changed was theatre. The output should be:

1. A short list of accounts to change today — the leaked and the reused ones.
2. New passwords generated, not invented. Use the [generator](/password-generator); it uses the browser's CSPRNG and never transmits anything.
3. 2FA switched on wherever it is offered, starting with email, banking and anything that can reset the others.
4. The export gone, and the vault re-exported only when you next need to.

If the reason you are auditing is that a device was lost or infected, stop here and read [what to do after a data breach](/blog/what-to-do-after-a-data-breach) instead. On a compromised machine, rotating passwords from that machine just feeds the malware a fresh set.

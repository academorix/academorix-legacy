# @academorix/outreach

The launch campaign's direct-outreach tool. It prepares outreach and never sends anything: email goes out as
**Resend broadcast drafts** a human sends, WhatsApp as a **local page of click-to-chat links** the owner opens one by
one, and calls as a **printable sheet**. Rules: `docs/runbooks/outreach.md`. Copy: `apps/reels/content/outreach/`.

## The contact list

Personal data. It lives **only** at `~/.config/academorix/outreach/contacts.csv` (folder `chmod 700`, file
`chmod 600`), never in the repo. Every output goes to `~/.config/academorix/outreach/out/` (files `0600`). The tool
prints counts, never a row, and refuses an `OUTREACH_DIR` inside the repository. Opt-outs:
`~/.config/academorix/outreach/optouts.txt`, one email or number per line; every command drops them.

Columns (headers are matched loosely, e.g. `E-mail`, `Mobile`, `WhatsApp`, `Club`, `Opt-in`; `validate` prints the
mapping): `name, role (owner|coach|manager), academy, city, country, email, phone, language (en|ar), source
(directory|whatsapp_group), source_detail (the directory's or group's name, optional), consent
(opt_in|existing_relationship|none), notes`. A missing consent column or cell means `none`.

## Commands (from the repo root)

```sh
node tools/outreach/src/cli.ts validate      # header mapping, E.164 phones, email checks, duplicates, gaps (counts only)
node tools/outreach/src/cli.ts segment       # out/segments/<audience>-<source>-<country>-<lang>-<consent>.csv + segments.json
node tools/outreach/src/cli.ts email --segment owners-directory-AE-en-none \
  --from "Academorix <hello@news.academorix.com>" --reply-to "<founder mailbox>"
                                             # previews in out/email-preview; with the key, Resend segment + drafts
node tools/outreach/src/cli.ts whatsapp      # out/whatsapp.html: wa.me links, sent / replied / opted-out ticks (localStorage)
node tools/outreach/src/cli.ts calls --top 40  # out/calls.html: owners first, then by city; only contacts with consent
```

`email` needs `RESEND_MARKETING_API_KEY`, which a human adds to Infisical `/agents`. Run it through the vault
launcher so the key exists only in that process:

```sh
tools/scripts/mcp.sh node tools/outreach/src/cli.ts email --segment … --from …
```

Without the key, or with a `[Placeholder]` still in the copy, or without `--from`, it writes the previews, says
what's missing and exits 0. What gets emailed: directory contacts with a business address get `d1` + `d2`; contacts
with consent get `s1`–`s3`; group-harvested contacts without consent get no email. Re-runs reuse the Resend segment
and skip drafts that already exist. The `{{{contact.academy}}}` and `{{{contact.listed_in}}}` variables are Resend
custom contact properties the tool creates; check them in the first draft's preview before sending.

## Checks

```sh
pnpm --filter @academorix/outreach typecheck && pnpm --filter @academorix/outreach lint && pnpm --filter @academorix/outreach test
```

Node 24 runs the TypeScript directly (type stripping); there's no build. Tests use fake records only
(`example.com`, `+971 50 000 00xx`).

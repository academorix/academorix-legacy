# tools/outreach — agent guide

Read `README.md` and `docs/runbooks/outreach.md` first.

## Rules

1. **The contact list never enters the repo.** Not in git, a test, a fixture, a log, a commit message or a report.
   Read it only from `~/.config/academorix/outreach/` (or `OUTREACH_DIR` outside the repo). Never open or print it
   to "check" something: run `validate`, which prints counts.
2. **Output is counts only.** No command prints a name, email, number or academy. A test asserts it; keep it green.
3. **Never send.** Resend broadcasts are created with `send: false`; nothing calls a send endpoint. The WhatsApp
   page is click-to-chat links; never add an API or automated WhatsApp sender, a broadcast list or a group.
4. **Channel rules are code:** directory contacts get business-address email only (`d1`, `d2`); group-harvested
   numbers get one hand-sent opener and no email; calls only for contacts with consent. Change them only with the
   runbook.
5. **Copy lives in `apps/reels/content/outreach/`**, never in this code. New Arabic lines go to
   `apps/reels/content/review-for-native-speaker.md`.
6. **Secrets:** `RESEND_MARKETING_API_KEY` from the environment only (Infisical `/agents` via
   `tools/scripts/mcp.sh`). Never print, log or write it. Tests use fake literals.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Contact list (name, role, academy, city, country, email, phone, language, source, group/directory name, consent, notes) | `~/.config/academorix/outreach/contacts.csv` on the owner's Mac (0600) | never in the repo; counts only on stdout; delete after the campaign (runbook §6) |
| Segments, WhatsApp page, call sheet, email previews | `~/.config/academorix/outreach/out/` (0600) | same data; deleted with the list |
| WhatsApp ticks (sent / replied / opted out per number) | the owner's browser `localStorage`, for `out/whatsapp.html` | stays on that browser; clear it after the campaign |
| Emailed contacts (email, first name, academy, directory name) | Resend segment `outreach-<key>` | processor outside the Gulf; delete non-opt-ins after the campaign |
| Opt-outs | `~/.config/academorix/outreach/optouts.txt` | kept after the campaign so no one is re-contacted |
| Test records | `src/__tests__` | fake only (`example.com`, `+971 50 000 00xx`) |

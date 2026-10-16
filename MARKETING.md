# Marketing launch: agent guide

The working guide for any agent picking up the Academorix launch campaign. Read this first, then
`apps/reels/README.md` and `apps/reels/AGENTS.md`. Last updated 2026-10-16.

## The campaign

- **Dates (Dubai time):** pilots get v1.0 on **Mon 19 Oct**. The teaser runs **20 Oct – 1 Nov** (one feature a day,
  then the countdown). The **public launch is Mon 2 Nov**.
- **Audience:** the Gulf first (UAE, KSA, Bahrain). Reels and ads use soft Gulf Arabic; the launch film and the
  trial emails use light Modern Standard Arabic. Digits are always Latin.
- **Offer:** a 15-day free trial of every Pro feature, no card. When the trial ends, the account goes read-only and
  nothing is deleted. Plans: Starter AED 249, Pro AED 449, Business AED 799 a month, excluding VAT.
- **Founding Academy offer** (the first 10 academies get Pro at AED 249 a month for 12 months): this is **on hold
  for ads** because the website doesn't show it yet (see Open items).
- **Channels:** Instagram and TikTok (`academorix`), LinkedIn (the **Figentra company page**), Google Ads, then X
  and YouTube Shorts.
- **Branch and PR:** `mkt/launch-campaign`, draft PR **#242**, worktree `.claude/worktrees/mkt-launch`.

## Where things are

| What | Where |
| --- | --- |
| Reels project (Remotion) | `apps/reels/` (`src/compositions`, `content/`, `scripts/`) |
| All copy (EN + AR) | `apps/reels/content/` (features `f01`–`f12`, teaser, countdown, launch day, LinkedIn, Google Ads, emails, WhatsApp) |
| Arabic review sheet (677 lines) | `apps/reels/content/review-for-native-speaker.md`. There's no generator script: when you change an Arabic line in a source file, change it here too. |
| Screen captures | `apps/reels/public/captures/{en,ar}/` + `manifest.json`; the script is `apps/reels/capture/capture.mjs` (brand-kit mocks only) |
| Renders (gitignored, on this Mac only) | `apps/reels/out/<lang>/<ratio>/`, listed in `out/INDEX.md` |
| Direct outreach (tool, copy, rules) | `tools/outreach/`, `apps/reels/content/outreach/`, `docs/runbooks/outreach.md` |
| Trial analytics | `packages/figentra/analytics` (UTM capture, marketing consent), `services/platform/tenancy/activation.ts` (`trial_activated` sent to GA4) |

## Commands (run in `apps/reels`)

```sh
node scripts/render.mjs missing                       # render only outputs not on disk (resumable; use after deleting stale files)
node scripts/render.mjs one FeatureReel f08-childrens-data en
node scripts/render.mjs qa '<id regex>'               # review stills → out/_frames/
pnpm index                                            # rewrite out/INDEX.md
pnpm typecheck && pnpm lint && pnpm test              # must stay green
```

To re-render one feature, delete its files and run `missing`:
`rm out/*/*/Feature*-fNN-*; node scripts/render.mjs missing`. Always look at the frames before calling it done
(contact sheets: `ffmpeg … tile=5x1`, `magick montage`).

## Direct outreach

About 250 emails and 240 numbers of Gulf coaches and academy owners, from a UAE sports directory and from academy
and coach WhatsApp groups. **Nobody opted in**, so every contact is `consent=none`, and the rules are in
`docs/runbooks/outreach.md` (branch `mkt/outreach`):

- **Directory contacts:** one identified B2B email (`d1`) and at most one follow-up (`d2`), business addresses only;
  no WhatsApp, no calls.
- **WhatsApp-group contacts:** one post in the group where its rules allow it (`whatsapp-group-post.md`); at most one
  hand-sent 1:1 opener naming the group; never a broadcast list, a new group or automated sending.
- **Opt-ins** (replied yes, started the trial) get the `s1`–`s3` emails, the warm WhatsApp follow-up and a launch-week
  call. Opt-outs are honoured within 24 hours; the list is deleted by 30 Nov.
- **Tool:** `node tools/outreach/src/cli.ts validate|segment|email|whatsapp|calls`. It reads the list only from
  `~/.config/academorix/outreach/`, prints counts only, and creates Resend **drafts** that a human sends.
- **Copy:** `apps/reels/content/outreach/` (`cold-email.json`, `whatsapp-1to1.json`, `whatsapp-group-post.md`,
  `call-script.md`, `early-access.md`), EN + Gulf AR. The founding offer is held out of it.

## Status

**Done:**
- 257 outputs rendered and QA'd.
- Post and carousel layout fixes.
- Distinct illustrations for f05 and f12.
- Copy facts corrected:
  - data location is the **EU (Ireland)**, not "the region";
  - card payments are "not switched on yet", with no false "Stripe approval" reason;
  - the privacy assessment and pen test are "planned, not done".
- Google Ads sitelink URLs checked on the live site.
- The founding offer is held out of the ads.
- f08 re-rendered with the corrected copy.

**MCP tools:** Buffer, Google Ads and Google Analytics are approved in Claude Code (`.claude/settings.local.json`)
and configured for OpenCode (`.opencode/opencode.jsonc`, kept out of git via `.git/info/exclude`). Keys come from
Infisical `/agents` through `tools/scripts/mcp.sh`. ElevenLabs and Meta Ads need the owner to sign in (OAuth):
`/mcps` in OpenCode.

## Open items, in priority order

1. **Arabic native-speaker review.** It blocks the first teaser post on 20 Oct.
2. **Real app screens for f05, f08, f10, f11** (they show illustrations now). This is in progress and blocked by a
   **demo-seed bug**:
   - All 43 demo guardian links stay `pending_claim`. Spec 052 needs the guardian to accept an invite, and
     `services/platform/tenancy/dev-seed-world.ts` step 5 never does.
   - Result: no `guardian-linked` events reach safety, iam or notifications. Families see no children, and the
     seed's care, records and development steps fail with "athlete not found". Staging uses the same seed, so it's
     affected too.
   - **Fix:** after step 5's loop, for each demo guardian (`world.guardians` → `userIds`), use
     `authAs({ tenantID, userID, name })` to call `people.myFamilyInvites({ authData })`, then
     `people.acceptFamilyInvite({ id, idempotencyKey: key("claim", id) }, { authData })` for invites in this
     tenant. This mirrors `claim` in `services/academy/people/testing.ts`.
   - Then re-run the seed and confirm `coverage` reaches 244/244.
   - **Capture plan after the fix:** the real apps (no fixture mode exists) against local Encore.
     - Console: Playwright on vite :3200. Access log `/health/access-log`, credentials `/health/credentials`, import
       `/people/athletes/import`, sign-up `/sign-up`, onboarding `/onboarding/academy`. For Arabic, set localStorage
       `academorix.console.locale=ar`.
     - Mobile: the iOS simulator. A debug build exists in DerivedData
       (`Academorix-eayhrawkrbkrhrceekdqmbfmdgqe/.../Academorix.app`); run `pnpm mobile` (Metro), and use Maestro
       subflows in `apps/mobile/.maestro/subflows/`.
     - Screens to shoot as athlete `zain@student.elite.academy`: home, goals, progress card. As guardian
       `sara@elite.academy`: safety pickup, one-time code + QR, `safety/access/[athleteId]`. Language: Settings →
       Language.
     - Add the clips to `capture/capture.mjs` and the manifest with `source: live-app`, set `visuals.clips` and
       `visuals.slides` in `content/features/f05|f08|f10|f11.json`, then re-render those features.
3. **Sound:** every video has a silent track. The ElevenLabs free plan blocks the Arabic voices (402). Upgrade the
   plan or book a voice actor, then run `pnpm voice` (`--music bed.mp3` for a licensed music bed) and re-render. A
   music-only mode doesn't exist yet.
4. **Buffer:**
   - Free plan limits: 3 channels (all used), 10 scheduled posts. That's enough for the 8 LinkedIn posts, not for
     Instagram or TikTok.
   - The LinkedIn posts are written in the founder's first-person voice, but the channel is the company page.
     Decide: the founder's own profile, or rewrite them in the company voice.
   - LinkedIn post 8 is dated Mon 9 Nov, but posts go out Tue/Thu/Sun.
   - Queue posts as **drafts only**, at 9:00 Dubai time.
5. **Placeholders:** `[Founder name]` in LinkedIn and the emails. Never invent one.
6. **Landing page:** add a `/pricing#founding` section to the website, then restore the "Held" block in
   `google-ads.md`. Possibly a console `?lang=ar` parameter for Arabic ads.
7. **Google Ads:** parked. Account 420-968-5947 has no billing, and its currency and timezone are unverified.
8. **Direct outreach** (blocks the first send on Tue 27 Oct):
   - **Counsel:** the five questions in `docs/runbooks/outreach.md` §8 (UAE PDPL/TDRA on a cold B2B email, the
     WhatsApp opener to group-harvested numbers, KSA before opt-in and SDAIA's draft Arts. 28–29, cross-border
     transfer to Resend and EU hosting, telemarketing rules for calls).
   - **CSV:** place it at `~/.config/academorix/outreach/contacts.csv` (`chmod 700` folder, `chmod 600` file), with
     `source` = `directory` or `whatsapp_group` and, ideally, `source_detail` = the directory's or group's name. Run
     `validate`.
   - **Resend:** add `RESEND_MARKETING_API_KEY` to Infisical `/agents`; add and verify `news.academorix.com` (SPF,
     DKIM, DMARC steps in the runbook §5).
   - **Copy placeholders:** `[Founder name]`, `[Company legal name]`, `[Postal address]`, and hosted URLs for the two
     stills in `cold-email.json` (the tool refuses to draft until they're filled).
   - **Native review** of the 84 new Arabic lines (`review-for-native-speaker.md` rows 594–677).
9. **Before merging PR #242:** CI (backend and Encore tests weren't run in marketing sessions), review the two
   `wip:` commits, and confirm the `12_trial_activation` migration on staging.

## Local state (this Mac, not in git)

- **Demo password:** kept in the macOS Keychain, item `academorix-local-demo`. Read it with
  `security find-generic-password -s academorix-local-demo -w` and pass it as `ACADEMORIX_DEMO_PASSWORD`. Never
  write it to a file or print it.
- **Hoisting workaround:** `services/node_modules/@react-pdf/renderer` is a symlink. `@figentra/pdf`'s dependency
  isn't hoisted, so `encore run` fails to load it. The proper fix is to add `@react-pdf/renderer` to
  `services/package.json` dependencies.
- **Local backend:** `encore run --port 4000` from `services/`, plus `node scripts/seed-dev.mjs [--reset]`.
- **Doc to correct:** `~/.config/opencode/mcp.json` has a HeroUI token in plain text, and OpenCode doesn't read
  that file. Move the token to Infisical and delete the file.

## Rules that bite

- Copy states only what's true today. Check claims against `REMAINING-TASKS.md`, `docs/LAUNCH-PLAN.md` and the live
  site. No feature that isn't live goes in an ad.
- No real people or minors in captures: demo world only (Elite Sports Academy, fictional names).
- Volt is never a background; the marks never animate; Arabic uses logical CSS (`check-rtl` runs in lint).
- Secrets live only in Infisical. Commit only when asked; stage explicit paths.

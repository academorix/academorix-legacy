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
- **Founding Academy offer** (the first 10 academies get Pro at AED 249 a month for 12 months, excluding VAT, then
  the normal Pro price): on the website at `/pricing#founding` (EN/AR/RU) once branch `mkt/founding-linkedin` is
  deployed, and back in `google-ads.md`. Enable the founding ad lines only after checking the anchor live.
- **Channels:** Instagram and TikTok (`academorix`), LinkedIn (the **Figentra company page**), Google Ads, then X
  and YouTube Shorts.
- **LinkedIn voice (decided 2026-10-16):** the posts go on the company page, so they speak as the company ("we"),
  never as one person, and carry no founder name. Emails are signed "The Academorix team / فريق Academorix".
- **Branch and PR:** `mkt/launch-campaign`, draft PR **#242**, worktree `.claude/worktrees/mkt-launch`.

## Where things are

| What | Where |
| --- | --- |
| Reels project (Remotion) | `apps/reels/` (`src/compositions`, `content/`, `scripts/`) |
| All copy (EN + AR) | `apps/reels/content/` (features `f01`–`f12`, teaser, countdown, launch day, LinkedIn, Google Ads, emails, WhatsApp) |
| Arabic review sheet (808 lines) | `apps/reels/content/review-for-native-speaker.md`. There's no generator script: when you change an Arabic line in a source file, change it here too. |
| Screen captures | `apps/reels/public/captures/{en,ar}/` + `manifest.json`; the script is `apps/reels/capture/capture.mjs` (brand-kit mocks; `--live` shoots the real console) |
| Renders (gitignored, on this Mac only) | `apps/reels/out/<lang>/<ratio>/`, listed in `out/INDEX.md` |
| Direct outreach (tool, copy, rules) | `tools/outreach/`, `apps/reels/content/outreach/`, `docs/runbooks/outreach.md` |
| Trial analytics | `packages/figentra/analytics` (UTM capture, marketing consent), `services/platform/tenancy/activation.ts` (`trial_activated` sent to GA4) |

## Trial emails

The six-email trial sequence (`apps/reels/content/email-trial.md`, signed "The Academorix team") is live in the
product, sent by the hourly `tenancy-trial-sweep` to the academy's billing managers in their language (EN, or light
MSA Arabic, right-to-left):

| Trial day | Copy day | Email | Skipped when |
| --- | --- | --- | --- |
| 1 | 0 | Set up your academy | a team exists |
| 2 | 1 | Bring your spreadsheet | 10+ athletes |
| 4 | 3 | Take your first register | a session exists |
| 8 | 7 | Invite a coach | a coach is on the staff (an accepted invite) |
| 10 | — | Product reminder (unchanged) | never |
| 13 | 12 | Send your first invoice | an invoice was issued |
| 14 | 14 | Choose your plan (merged into the day-14 reminder; says "in 2 days") | never |

Only self-serve sign-ups get the tips; nothing after a plan is chosen or the trial ends. Each tip goes once (the
`trial_nurture_sends` record). Tips are the opt-out `tips` notification category; the reminders stay mandatory.
Links carry `utm_source=email&utm_medium=lifecycle&utm_campaign=trial&utm_content=d<N>-<lang>`; replies go to
`hello@academorix.com`. Code: `services/platform/tenancy/trial-nurture.ts`,
`services/platform/notifications/trial.ts`, template `packages/academorix/emails/src/emails/trial-nurture.tsx`. A copy
change goes in the template (both languages) and in `email-trial.md`.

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
- f08 re-rendered with the corrected copy.
- Demo-seed guardian links fixed; live console screens in f08 and f11 (re-rendered).
- Landing extras (`mkt/landing-extras`):
  - floating WhatsApp chat button (EN/AR/RU prefilled text, `data-cta="whatsapp"`). It renders only once a number is
    set: Sanity `siteSettings.contact.whatsapp`, else the build env `NEXT_PUBLIC_WHATSAPP_NUMBER`. The number
    (+971 50 790 0848) is now in the content snapshot; it reaches Sanity with the studio seed `--missing`.
  - console links on `/ar` and `/ru` carry `lang=ar|ru` (`resolveHref`), UTM decoration kept
    (`apps/web/scripts/console-links.test.mjs`);
  - studio seed check green again (the `labels.roi` copy is back in the snapshot, without the card-on-file claim);
  - `launch-day.md` LinkedIn story post in the company voice, as on `mkt/founding-linkedin`.
- LinkedIn posts rewritten in the company voice; post 8 moved to Tue 10 Nov; no `[Founder name]` left anywhere.
- `/pricing#founding` section on the landing (EN/AR/RU, Sanity `pricingFounding` + local fallback, test).
- Founding ad lines restored; console `?lang=ar` added and used in the Arabic ad URLs.
- Trial nurture emails live in the product (`mkt/trial-emails`, see Trial emails above; tenancy migration
  `13_trial_nurture`). The day-14 email says "ends in 2 days, on <date>" and keeps the Founding Academy line;
  `email-trial.md` and its review rows match.
- Direct outreach tool, copy and compliance runbook (`mkt/outreach`, see Direct outreach above).
- Press kit and testimonial consent drafts (`mkt/press-kit`): embargoed press release (EN/AR), fact sheet, journalist
  FAQ, pitch email, media list in `apps/reels/content/press/`; consent form with a separate guardian form, adults only
  by default, in `apps/reels/content/consent/` (**draft for legal review, not for signature**).
- All five branches merged into `mkt/launch-campaign` (2026-10-16); the review sheet has 808 rows, renumbered.

**MCP tools:** Buffer, Google Ads and Google Analytics are approved in Claude Code (`.claude/settings.local.json`)
and configured for OpenCode (`.opencode/opencode.jsonc`, kept out of git via `.git/info/exclude`). Keys come from
Infisical `/agents` through `tools/scripts/mcp.sh`. ElevenLabs and Meta Ads need the owner to sign in (OAuth):
`/mcps` in OpenCode.

## Open items, in priority order

1. **Arabic native-speaker review.** It blocks the first teaser post on 20 Oct.
2. **Real app screens: console done, mobile still open.**
   - **Done (2026-10-16):** the demo seed now accepts each demo guardian's family invite (step 5a in
     `dev-seed-world.ts`, commit `dc84433a`; `dev-seed.test.ts` proves Sara sees her children). Local coverage went
     from 202 to **227/244**. The other 17 empty tables have no demo seeder at all (commerce debit notes and ZATCA
     credentials/submissions, finance staff file tables, front-desk cashier/till, identity API keys, notifications
     suppressions/WhatsApp contacts, tenancy custom domains, sample records, subscriptions, trial activations): new
     seed work, not this bug.
   - **Console captures are live** (`node capture/capture.mjs --live`, `source: live-app`, EN + AR, dark):
     `console-live-access-log`, `console-live-credentials` (f08 beats 2-3, slides 3-4), `console-live-sign-up`,
     `console-live-import`, `console-live-onboarding` (f11 beats 1-2, slides 1-3). The sign-up carousel is paused on
     the trial slide, because the founding offer isn't cleared for ads. f11 beat 3 uses the schedule mock shot in dark (`console-schedule-dark`) so it matches. f08 and f11 are re-rendered.
   - **Still open: the mobile clips** (f05 athlete home, goals and progress card; f08 safe pickup, one-time code + QR;
     f10 language switch). The simulator, dev client and Metro (`pnpm exec expo start --port 8082 --dev-client`) are
     ready. Sign-in goes through `apps/mobile/.maestro/subflows/sign-in-live.yaml` (NAME `Zain.*` / `Sara.*`,
     DEMO_PASSWORD from the shell), and the clips are recorded with `xcrun simctl io <device> recordVideo`. The
     first attempt stopped at the sign-in list, and the session ran out of server time before a retry. f05 and f10
     keep their current visuals until then.
3. **Sound:**
   - **Done:** the 24 feature reels are voiced by Amazon Polly (`3f4b9a7d`: Zayd for Arabic, generative Matthew for
     English). The bed is Pixabay "Advertising - Electro Theme" by StudioKolomna, 18 dB under the voice. The bed file
     is `apps/reels/public/music/bed.mp3` (gitignored) and is free under the Pixabay Content License.
   - **Still silent:** the other videos (launch film, teaser, countdown, stories).
   - **Owner check:** the Arabic voice still needs the native review.
4. **Buffer:**
   - Free plan limits: 3 channels (all used), 10 scheduled posts. That's enough for the 8 LinkedIn posts, not for
     Instagram or TikTok.
   - Queue the 8 LinkedIn posts (company voice, dates fixed: Tue/Thu/Sun) as **drafts only**, at 9:00 Dubai time.
5. ~~**Placeholders**~~ **Done:** LinkedIn speaks as the company; emails are signed by the team.
6. **Landing page:** ~~section and ad lines~~ done (`mkt/founding-linkedin`). What remains:
   - deploy the web app, then check `/pricing#founding` and `/ar/pricing#founding` live before enabling the
     founding ad lines;
   - import the content: run the studio seed so Sanity has the `pricingFounding` section. Until then a dataset
     pricing page without it counts as stale and the local snapshot serves `/pricing` (by design);
   - deploy the console so `?lang=ar` works on `console.academorix.com`;
   - owner check: the pitch deck says "the first 10 academies **live by day 90**"; the site says only "first 10"
     and "we confirm your place in writing". Add the day-90 condition if it still holds.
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
   - **Native review** of the 84 new Arabic lines (`review-for-native-speaker.md` rows 596–679).
9. **Press kit:** fill `[Spokesperson name, title]`, `[Media contact name, email]`, `[Press email]`, `[Phone]` and
   approve the draft quote; counsel reviews the testimonial consent (questions at its end) before anyone signs it.
   Native review of the 129 press/consent Arabic lines (rows 680–808).
10. **Before merging PR #242:** deploy staging; run tenancy migrations `12_trial_activation` and `13_trial_nurture`
    there; run the studio seed with `--missing` (new WhatsApp strings, `siteSettings.contact.whatsapp`, the
    `pricingFounding` section); review the two `wip:` commits. `pnpm verify` and `encore test` for tenancy, notifications and config are green
    locally (2026-10-16).

## Local state (this Mac, not in git)

- **Demo password:** kept in the macOS Keychain, item `academorix-local-demo`. Read it with
  `security find-generic-password -s academorix-local-demo -w` and pass it as `ACADEMORIX_DEMO_PASSWORD`. Never
  write it to a file or print it.
- **Hoisting:** fixed. `@react-pdf/renderer` is a `services/package.json` dependency through the catalog (commit
  `e3e20c02`), so the symlink is gone.
- **Local backend:** `encore run --port 4000` from `services/`, plus `node scripts/seed-dev.mjs [--reset]`.
- **Doc to correct:** `~/.config/opencode/mcp.json` has a HeroUI token in plain text, and OpenCode doesn't read
  that file. Move the token to Infisical and delete the file.

## Rules that bite

- Copy states only what's true today. Check claims against `REMAINING-TASKS.md`, `docs/LAUNCH-PLAN.md` and the live
  site. No feature that isn't live goes in an ad.
- No real people or minors in captures: demo world only (Elite Sports Academy, fictional names).
- Volt is never a background; the marks never animate; Arabic uses logical CSS (`check-rtl` runs in lint).
- Secrets live only in Infisical. Commit only when asked; stage explicit paths.

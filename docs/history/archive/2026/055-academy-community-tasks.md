> Archived 2026-11-19. The finished slice plan and task-to-requirement map of spec 055 (every box ticked); the design is `docs/specs/055-academy-community/design.md`, open work is in `REMAINING-TASKS.md`.

# Implementation Plan — Spec 055 Academy community

Design: `design.md`. Decisions: `decisions.md`. Each task names the requirement it serves. A box is
ticked only when the code is in this branch; "not run" means the test exists but needs the Encore
test runner with Postgres (Docker), which was off on the build machine.

## Slice 1 — Spec

- [x] 1.1 `decisions.md`: every question answered, owner-to-confirm marked.
- [x] 1.2 `design.md`, this file.
- [x] 1.3 ADR 0033 (service), 0034 (video provider interface), 0035 (client dependencies).
- [x] 1.4 DPIA draft `docs/policies/dpia-academy-community.md`.

## Slice 2 — Rules and backend

- [x] 2.1 `@academorix/domain` `community/`: visibility, posting, hold, media + consent gate,
      comments and replies, reactions and emoji, share, report threshold, retention, name
      masking, notification text, text filter. Unit tests. (Req 1–6, 8, 9)
- [x] 2.2 Ids, permissions (`community.view · post · participate · moderate · live · oversee`),
      role bundles, support Stripping List, module flag `community` (`pilot: false`),
      notification category `community`. (Req 2.5, 6, 8)
- [x] 2.3 `services/comms/community`: database, migration (RLS ENABLE + FORCE), entities, ORM,
      cache (idempotency, rate limits), settings definitions and reader, flag gate. (Req 9.3)
- [x] 2.4 Posts, stories, shares, feed, post detail, taggable athletes with consent. (Req 1–4)
- [x] 2.5 Comments with one level of replies, reactions, follows, blocks, rules acceptance.
      (Req 5, 6.2, 6.5)
- [x] 2.6 Reports, hold on threshold and `child_safety`, safeguarding hand-off, moderation queue
      and decisions, DSL oversight with logged reads. (Req 3.5, 6)
- [x] 2.7 Consent withdrawal (`people.athlete-updated`), leavers (`iam.grant-changed`), story
      and retention purges (crons), tenant erasure, account erasure. (Req 3.2, 4.2, 9)
- [x] 2.8 Files: purpose `community_media`, derived EXIF-free variant, variant-only signed URLs
      (`ownedFileUrl` + batch `ownedFileUrls`). Tenancy: `resolveScopePath`. Config: `moduleFlag`.
      Photo consent comes from `people.athlete-updated` into `athlete_facts`. (Req 1.4, 2.3, 3)
- [x] 2.9 Service tests written: isolation, migrations, community rules, consent, erasure, live.
      All 41 pass on Postgres (run 2026-11-11). (Req 9.3)
- [x] 2.10 `AGENTS.md` PII table (root + service), service README.

## Slice 3 — Client contract

- [x] 3.1 `@academorix/api`: `community.ts` contract, `http/routes-community.ts`,
      `react/community.tsx` hooks, generated client, route fit check.
- [x] 3.2 Analytics events (`community_post_created`, `community_story_viewed`,
      `community_live_joined`, `community_reported`), enums only. (Req 9.4)
- [x] 3.3 i18n keys en / ar / ru (settings, notification category, mobile and console screens;
      slices 4 and 5).

## Slice 4 — Mobile (`apps/mobile`)

- [x] 4.1 Community tab behind the flag: feed, story tray, pull-to-refresh, empty / error states.
- [x] 4.2 Story viewer; composer (audience, photos, tag athletes with consent state, "no athletes
      shown"); share sheet.
- [x] 4.3 Post detail, comment sheet with replies, reaction bar, emoji picker.
- [x] 4.4 Report, block, hide; rules gate; moderation contact.
- [x] 4.5 Staff: moderation list (approve / remove / escalate).

## Slice 5 — Console (`apps/console`)

- [x] 5.1 Community page behind the flag: feed, composer.
- [x] 5.2 Moderation queue; DSL oversight view.
- [x] 5.3 Community settings rows.

## Slice 6 — Live

- [x] 6.1 `VideoProvider` interface, Cloudflare Stream adapter (signed playback, direct upload,
      live inputs, recording deletion), fake provider, environment guard. (Req 7.1, 7.2)
- [x] 6.2 Live sessions: create, start (consent confirmation), end, replay window, purge.
      Live comments and reactions. (Req 7.4–7.6)
- [x] 6.3 Clients: live list, viewer, "Go live" for staff — shown only when a provider is set.
- [x] 6.4 Tests with the fake provider (`live.test.ts`, passing).

## Not in this spec's build (stated in the pull request)

- An in-app camera broadcaster (the starter uses a streaming app with the URL and key shown
  once); a realtime stream for live comments (CD-15, polling in v1). The Cloudflare adapter has
  never been run against a real account.
- Store questionnaire answers and the demo account content (owner, store consoles). (Req 10)
- Automated image moderation (the hook exists; no provider).

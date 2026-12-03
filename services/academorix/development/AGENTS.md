# development — agent notes

- Rules are `@academorix/domain`'s (`development/*`, `player-card`, `card-config`, `wearables`).
  Don't re-implement a norm, PB, trend, promotion, scouting visibility or share rule here.
- The card has one writer: `saveAssessment`. Suggestions (any source) only pre-fill.
- Scouting is restricted: every endpoint calls `viewerOf()` first; the note body is never
  put in an audit event, a log or another service's payload. Athletes and guardians never
  qualify, whatever their grants.
- Read models (`dev_*`) are written only by `internal.ts` (events + sync endpoints), never
  from request input.
- `test-world.ts` is for tests only.
- Share links: the snapshot is built only in `api-shares.ts` from the owning record, with the
  domain's `development/shares` helpers and the card's consent rule — never from request text.
  Never store or log the raw token; `publicShare` answers `null` for every miss, never a reason.
- Goals: `settleGoals` (goals.ts) is the only automatic writer of `achieved` / `missed`. A
  suggestion engine may only pre-fill a goal (`source: "suggested"`, accepted by a coach) —
  never approve, decline or overwrite one. Junior privacy is applied in `goalView` (the data
  layer), never in a screen.

## PII

| Data                                 | Table            | Class    | Notes                                                                                                                                       |
| ------------------------------------ | ---------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Athlete names, date of birth, gender | `dev_athletes`   | pii      | read model from people; norms + the minors share rule                                                                                       |
| Photo consent (effective)            | `dev_athletes`   | internal | read model; gates certificate / card sharing                                                                                                |
| Guardian ↔ athlete links             | `dev_guardians`  | internal | own-children visibility                                                                                                                     |
| Assessments + coach notes            | `assessments`    | internal | notes are staff-only on the wire                                                                                                            |
| Test results                         | `test_results`   | internal | families see their own children's                                                                                                           |
| Wearable goal-metric readings (top sprint / shot speed, time to 18 km/h, shots per session) | `metric_readings` | internal | numbers only, one per session; feed wearable performance goals; same visibility as goals (numbers hidden for juniors) |
| Prospects (names, birth year, club)  | `prospects`      | pii      | restricted (scouting); year of birth only                                                                                                   |
| Parent contact of a prospect         | `prospects`      | pii      | restricted; used once, for the CRM lead of a trial invite                                                                                   |
| Scouting notes                       | `scouting_notes` | special  | restricted; visibility per note; body never audited                                                                                         |
| Coach notes (free text on an athlete) | `coach_notes`    | pii      | `coach_only`: staff covering the note's team; `family`: also guardians + the athlete (filtered in SQL); body never audited; notification preview ≤ 90 chars, no child name |
| Awards + certificates                | `awards`         | internal | a minor's certificate leaves the app with consent, first name only; the bulk PDF export is staff-only and audited (count only)               |
| Gradings (grade before / after, result, coach note) | `grading_sessions`, `grading_candidates` | internal | staff over the team; the family sees results, never the coach's note |
| Goals (titles, targets, reasons)     | `goals`          | internal | athlete + guardians + the team's coaches; numbers hidden for juniors                                                                        |
| Goal check-ins (value / note)        | `goal_check_ins` | internal | never in an event or a notification                                                                                                         |
| Goal check-in photos (row 2.33)      | `goal_check_ins.photo_file_ids` | pii | file ids only of the caller's own `goal_photo` uploads in platform/files (private bucket, scan-gated, owner = the check-in); a minor's photo is accepted and served only while photo consent stands (`checkInPhotoDecision`, the certificate rule); signed per read (5 min, the EXIF-free 1024 px variant once derived), never stored as a URL; audit records the check-in and file ids only |
| Term review block (row 2.33)         | — (read only)    | pii      | `termReviewInternal` hands reports goal titles / statuses, standing awards, card overall + changed attribute labels and **family-visible** coach notes only; never a `coach_only` note, an assessment note, a proposal or a revoked award; a family copy drops card numbers by `hideNumbersUnderAge` |
| Guardian cheers (short message)      | `goal_cheers`    | internal | shown to the athlete, guardians and coaches; never in an event                                                                              |
| Share snapshots (public)             | `shares`         | pii      | PUBLIC by token: minor = first name + last initial; no location / photo; academy only on an adult's own share; token stored as SHA-256 only |
| Special cards (kind, title, awarder) | `special_cards`  | internal | the athlete, guardians, coaches, staff; title has no school or location                                                                                     |
| Card photo + cut-out refs            | `card_photos`    | pii      | a child's photo (object-storage refs, never bytes / data URIs; an uploaded `card_photo` is attached to the athlete and signed per read); only while photo consent is granted. READ (served the realistic photo / cut-out) only by the athlete themself (an adult, or 13+ with their own login), their guardians and their assigned coaches: a `coach` / `head_coach` grant on one of the athlete's team nodes (`coachesTeam`; a branch or root coach grant, owner / admin through `*` and an "admin, own teams" grant do not count). WRITTEN (set, removed, stylised avatar made) by the guardians, the assigned coaches and, write-only, the academy's owners / admins (`managesCardPhoto`): refused without photo consent, and their reads stay null (they see the stylised render, never photoreal). Every other viewer gets no ref (ACA-3979). An attached `card_photo` file is signed only by development (`ownedFileUrl`); files seals it on its own download route, its uploader included. A card photo belongs to one athlete for good: a file attached to another athlete is refused as a miss (`attachCardPhotos`, not_found, nothing said about the other athlete; files' `ONE_OWNER_PURPOSES` too). A photo consent withdrawal removes the refs and their files (`withdrawCardPhoto`, with the avatar). Audited by ids only (athlete id + actor, a set / removed flag); never a ref, file id or name in an audit diff or event                 |
| Stylised avatar (row 12.25)          | `card_avatars`   | pii      | file ids of a GLB model + PNG render in platform/files (`avatar_model` / `avatar_render`, owner = the athlete) and the provider ref; made only while photo consent is granted (the guardians' yes from people and no Consent Centre Photos "no", `effectivePhotoConsent`, ACA-1207) and, for a child, the first-use family consent stands (`development_family_consent_required`, checked before the photo leaves and again before the avatar is kept; `family-consent.ts`), photoreal refused; the source photo (the caller's own `card_photo` upload, never one attached to another athlete) is attached to the athlete before the provider call and deleted right after it, success or failure, unless it is the current card photo (ACA-3979); a consent withdrawal from either source deletes both files, the provider copy and the row (`api-avatars.ts`), and `withdrawCardPhoto` removes any source photo still left; never in an audit diff |
| Share-token hashes                   | `share_tokens`   | internal | global by design (hash, share id, tenant, expiry) — no PII                                                                                  |
| Match stats (appearances, minutes, goals, assists, clean sheets; counts only) | `athlete_match_stats`, `athlete_season_stats` | internal | Match Day (`match.realtimeProfiles`): recomputed from competition's log on each `match-events` message; same visibility as the PlayerCard; no names, notes or injuries |
| Match milestones (first goal, 10 appearances, hat-trick) | `milestone_awards` | internal | once per athlete / kind / fixture; the award it grants follows the awards rules |

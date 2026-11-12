# Academy community walkthrough, 2026-11-11 / 12 (release gate, item 6)

Spec 055, PR 874, branch `feat/community`. Every role was run against the local backend
(`encore run`, namespace `walkthrough-community`), the demo academy ("Elite Sports Academy",
`seed:dev` + `seed-community-demo.mjs`), the console on `localhost:3200` and the iOS simulator
(iPhone 17 Pro, iOS 26.5, the installed dev client, the local bundler). Demo data only: every name
on these screenshots is from the seed, the photos are generated score cards and the video is the
fake provider's test pattern. Sign-in was by magic link. One screenshot has the stream key blacked
out (`app-coach-go-live-stream-details-key-redacted-en-light.png`).

The walk ran in two sittings: the first covered the coach in the app and the owner's readiness
card; the second covered the parent, the under-18 athlete, the moderator and the safeguarding lead
in the app, and the owner, the moderator and the safeguarding lead in the console.

File names: `<surface>-<role>-<what>-<language>-<theme>.png`. `fixed` in a name means the picture
was taken after a fix made during this walk.

## Who was who

| Role | Demo member | What the server said (`/community/home`) |
| --- | --- | --- |
| Coach | Omar Haddad | staff, posts and goes live for two teams, can't moderate |
| Parent (guardian) | Sara Al Mansoori, Khalid Al Mansoori | guardian, can comment and react, can't post |
| Athlete under 18 | Zain Rahman | athlete, minor, can react, can't comment or post |
| Moderator (admin) | Farah Al Nuaimi | staff, can moderate, can't oversee |
| Moderator (owner) | Reem Aziz | staff, can moderate, on the safeguarding lead rota |
| Safeguarding lead (DSL) | Huda Saeed | staff, can moderate and oversee |

## What was seen

### Coach, app (first sitting; English light, some English dark and Arabic dark)

Home strip (with and without content), the full-screen feed (text post, photo post, clip, share),
the list feed, a post, the comments sheet, a comment posted, comment actions, the reaction tray, a
reaction, the report sheet and "report sent", post actions, compose, a story (photo, clip), the
live list, a live room as viewer, go live (the consent count, then the stream details for a
streaming app: this is the broadcast screen, CD-21: the phone's own camera is not built), the
broadcaster's room in light and dark, community sounds in settings, the paused notice in the feed
after the readiness gate was unmet. Files `app-coach-*`.

### Parent, app (Arabic dark, English light, Arabic light for the re-checks)

- Home strip: stories rail, "Live now", "See all"; no "add story" (`app-parent-home-strip-*`).
- Feed, full screen and list; a clip plays; no compose button and no share button
  (`app-parent-feed-*`).
- Comments sheet, a comment posted, a reaction, post actions (report, unfollow team, block), the
  report sheet with its five reasons and the moderation contact.
- A story, with a 4:5 photo shown whole and a Report button.
- Live list and live room: video plays, live comments, reaction, report flag.
- **Child-safety report on the live stream**: sent from the room; the stream was paused for
  everyone else at once (seen as the athlete, below) and left the reporter's own list.

### Athlete under 18, app (English light)

- Feed and clip (`app-athlete-minor-feed-en-light.png`).
- Comments: read-only, "Athletes under 18 can react, but can't comment in this academy's
  community"; no compose anywhere.
- Live list, and the **paused-for-review** room: no video, "Paused for review", comments closed
  (`app-athlete-minor-live-paused-for-review-en-light.png`).
- Home: **not seen** (see defect 6).

### Moderator, app and console

- App queue (`app-moderator-queue-en-light.png`): the reported comment has Approve, Remove and
  "Send to safeguarding lead"; the stream under child-safety review has **no** decision for a
  moderator, as CD-18 says.
- Console (English dark): feed, queue, a queue item with its decisions. No Oversight tab.

### Safeguarding lead, app and console

- App queue: the paused stream has Resume and Remove; the feed with compose and share; post
  actions with "Moderate".
- Console (English dark): feed, Oversight ("Every view here is logged"), a post with its trail,
  the live session, the queue with the paused stream marked "Check first" and the review drawer
  with "Resume the stream" and Remove.

### Owner, console (English light, Arabic dark)

Feed, post menu (Share, Report, Moderate), comments, moderation queue, Oversight, live list, the
live session drawer, the readiness card on `/settings/privacy` in both states (missing: first
sitting, English light; both done: Arabic dark), the paused notice on the community page while the
gate was unmet, and the "Sharing to social channels (Buffer)" settings card in its off state.

## What was NOT seen, and why

| Not seen | Why |
| --- | --- |
| The "Share to social channels" dialog and a send (Z2) | `community.externalPublishing` is off by default and the academy has no Buffer key; switching it on means storing a key in the settings field. Only the settings card (off state) and the post menu without the action were seen. |
| "Go live" from the phone's own camera | Not built (CD-21). The broadcast screen that exists gives the stream details for a streaming app; that was seen. |
| A real camera feed, Cloudflare Stream, a real replay | Local work uses the fake video provider (a test pattern). |
| Video playing in the console | The headless browser used for the console shots does not play HLS; the player stayed at 0:00. Not checked in a desktop browser. |
| The athlete's Home community strip | The athlete Home answers "Not found" in this demo world (defect 6). The community was opened from a link instead. |
| A guardian or athlete composing | Both academy switches are off (the default), so nobody but staff has a compose button. The switched-on path was not walked. |
| An under-18 post held for approval | Needs `community.posting.athletes` on; not walked. |
| Russian | Not walked on either surface. |
| Console in Arabic light / English dark for the owner; app in Arabic light for most screens | Time. Each surface was seen in both languages and both themes, but not every screen in all four combinations. |
| Android | Simulator only (iOS). |
| Maestro journeys, Playwright e2e | Not run in this sitting (see the commit message / report for what ran). |
| The dev client's floating "Tools" button | It is the development build's own button, not the app's; it covers part of some screenshots. |

## Defects

Severity: **high** = wrong for a child's safety or blocks a role; **medium** = a member is misled
or stuck; **low** = cosmetic.

### Fixed in this walk

| # | Severity | Where | What | Fix |
| --- | --- | --- | --- | --- |
| 1 | high | app live room, console live drawer (`packages/academorix/api/src/react/community.tsx`, `useLiveSession`, `useCommunityPost`) | After a member's own child-safety report the server hides the stream from them (`not_found`), but the room kept the copy from before and **the video went on playing** for the reporter (`app-parent-live-room-after-child-safety-report-ar-dark.png`). Same for a reported post left open. | `withoutGone` (`packages/academorix/api/src/react/gone.ts`, tested): a record that now answers `not_found` drops its earlier copy. The app room then shows "not found" with the header's back button (`apps/mobile/app/community/live/[id].tsx`). Seen: `app-parent-live-room-gone-after-report-fixed-ar-light.png`. |
| 2 | medium | app `apps/mobile/app/community/report.tsx`, console `.../community/report.tsx` | The "report sent" sentence came from the server in English only, so an Arabic member read English (`app-parent-live-report-sent-english-in-arabic-ar-dark.png`). | Both clients say it from the catalog (`*.community.report.doneSafety` / `doneOther`, en / ar / ru). Seen: `app-parent-live-report-sent-arabic-fixed-ar-light.png`. |
| 3 | medium | app: posts, captions, comments, stories, live comments, the queue; console: the same | Text a member wrote in the other direction's language lost its punctuation: "Come on girls!" showed as "!Come on girls", "17:00." as ".17:00" in the Arabic layout. | App: `memberText` (`apps/mobile/lib/member-text.ts`, tested) isolates each line. Console: `dir="auto"` on the member's text. Seen: `app-parent-feed-member-text-fixed-ar-light.png`, `console-owner-community-feed-member-text-fixed-ar-dark.png`. |
| 4 | medium | app `apps/mobile/components/community/moderation-actions.tsx` | The safeguarding lead resumed a stream paused for a child's safety with **one tap** in the queue, no question asked, and the toast said "Approved" (`app-dsl-resumed-on-one-tap-en-light.png`). | Resume asks first ("Resume this stream?") and the toast says "Stream resumed". Not re-seen on the simulator after the fix (the lead's app session was not reopened); typecheck only. |
| 5 | medium | console `.../community/live.tsx` | A member on the safeguarding lead rota opening a paused stream saw the player and "Live", and nothing saying it is paused (`console-owner-live-session-paused-no-notice-ar-dark.png`). | The paused notice shows whenever the stream is paused, above the player the lead still gets. Seen: `console-owner-live-session-paused-notice-fixed-ar-dark.png`. |
| 5a | low | console `.../community/external.tsx:284,294`, `tests/e2e/console/community.spec.ts` | The share card's "Switch it on" / "Add the Buffer key" links pointed at `#community.…`; the fields' ids are `setting-community.…`, so the links opened the page without reaching the field. A second e2e expectation still had the old address of the readiness link. | Addresses corrected (the fields' ids were read from the running page). |

From the first sitting (already in the working tree, committed with this page): the paused notice
in the app feed and on the console community page while the readiness gate is unmet; the readiness
link landing on the moderation-contact field; a story's 4:5 photo shown whole instead of cropped
(`media-fit.ts`, tested); a text post clear of the action rail; a reaction in the list feed no
longer opening the post; community sounds never loading `expo-audio` on a binary built before it
(tested); `Cache-Control: no-store` on the effective settings answer so a reloaded console
settings page is not emptied by the browser's own re-validation (tested in
`services/platform/settings`).

### Open

| # | Severity | Where | What |
| --- | --- | --- | --- |
| 6 | high (for the role), not community code | athlete Home; `GET /people/athletes/:id/profile` (`services/academy/people/access.ts`, `loadViewer` / `visibleAthlete`) | Both demo athletes with their own login (the under-18 and the adult) get `not_found` for **their own** profile, so the athlete Home is one "Not found" screen and the Home community strip can't be seen (`app-athlete-minor-home-not-found-en-light.png`). No difference from `main` in that file. Not established whether it is the demo seed (the athlete row not linked to the login in people's database) or the self-read rule. Needs a look before an athlete uses the app. |
| 7 | medium, not community code | arrival journey + any route opened from a link (`apps/mobile/app/onboarding.tsx` and the gate that sends a member there) | While a member's arrival journey is still pending, opening the live room from a link remounts the room several times a second: "live joined" is tracked and the live-start sound is asked for on every mount, and three times it ended in React's "Maximum update depth exceeded" (`app-dsl-live-room-render-error-arrival-pending-en-light.png`). With the journey finished the room mounts once. A push notification for "live now" opened by a member who has not finished arriving would hit this. Cause not traced further than that. |
| 8 | medium | app live list (`apps/mobile/app/community/live/index.tsx`), app room header | A paused stream still shows the red "LIVE" pill in the list and in the room header; only the room body says "Paused for review". The react button also stays on a paused room though the server refuses reactions. |
| 9 | medium | app room for a `community.oversee` holder | Same as defect 5 on the phone: the lead gets the video with nothing saying the stream is paused. Not fixed here. |
| 10 | low | console queue after "Resume" | The resumed stream left the queue at once. CD-18 says a stream ever paused is evidence until the lead closes the review; whether "resume" is meant to close the review in the queue was not checked against the server. |
| 11 | low | app, under-18 comments sheet | The "can't comment" sentence appears twice (empty state and footer) (`app-athlete-minor-comments-read-only-en-light.png`). |
| 12 | low | app full-screen feed, light theme | The top bar keeps its dark gradient and white labels over a light text post; "Following" / "My teams" are low-contrast (`app-parent-feed-en-light.png`). |
| 13 | low | console, Arabic | The level word after an audience ("Team", "Academy") and the view name "كل sessions" stay in English (`console-owner-community-feed-ar-dark.png`, `console-owner-live-list-ar-dark.png`). |
| 14 | low | app comments composer, Arabic | The send arrow does not mirror. |
| 15 | medium, not community code | manager Home in the app | Raw message patterns on the cards: "{count, plural, one {# unread} other {# unread}}" (seen as the admin and the lead, English). |
| 16 | low, not community code | parent Home checklist, Arabic | "أكمل الإعداد" appears twice (one open, one done). |
| 17 | note | staff in the app | Staff mode always locks the app on a cold start; on the simulator (no passcode set) the system passcode sheet appears. Nothing was typed into it; the walk continued with "Sign in another way". Not a defect, but it made the staff walk on the phone slow and is why some staff screens were opened from links. |
| 18 | not confirmed | app comment field, Arabic layout | One comment typed by the automation came out with doubled words ("Thanks Thanks coachcoach, …", `app-parent-comment-posted-ar-dark.png`). The keystrokes had been sent once before the field had focus, so this is most likely the automation; not reproduced by hand. |

### After the walk (2026-11-12, review-fix pass; code and unit checks only, not re-seen on a device)

| # | Now | What changed |
| --- | --- | --- |
| 8 | fixed | The list, the "Live now" row and the room header show a neutral "Paused for review" pill instead of the red LIVE pill (`apps/mobile/components/community/live-pill.tsx`), the screen reader hears the same, and the react button is not offered on a paused room. |
| 9 | fixed | A member who still gets the video of a paused stream (the safeguarding lead) sees a notice over it: "Paused for review" and that viewers see nothing until the lead resumes or ends it (`mobile.community.live.pausedLead`, en / ar / ru). |
| 11 | fixed | The empty state of the comments sheet no longer repeats why a member can't comment; the composer's place says it once. |
| 12 | fixed | The full-screen feed's top scrim is black/70 (was black/40), so the white labels keep about 8:1 over a light text post. |
| 13 | part fixed | "كل sessions": the three community tables take their noun from the catalog (`console.community.{live,oversight,moderation}.{noun,plural}`, en / ar / ru). The level word after an audience ("Team", "Academy") is the academy's own level name from `useScopeLabel` (`@academorix/tenancy`), shown as stored, as in the scope picker everywhere in the console: not community code, left as is. |
| 14 | did not hold | The send button already uses the shared mirrored icon (`<Icon as={Send} mirror>`, the same as the messaging composer), and the Arabic screenshot shows the paper plane pointing to the leading side (`app-parent-comments-sheet-ar-dark.png`). |
| 6, 7, 15, 16, 17 | untouched | Not community code (people's self-read, the arrival journey gate, the manager Home cards, the parent checklist, staff lock). |
| 10 | open | Not checked further: whether "resume" should keep the stream in the lead's queue until "Close review". |
| 18 | open | Not reproduced. |

## State left behind

The demo live stream "U12 Girls v City Stars — live" is **paused for review** again (the second
parent's child-safety report, made to check fixes 1 and 2) and sits in the safeguarding lead's
queue. Two demo guardians have it hidden (their own reports). Local data only.

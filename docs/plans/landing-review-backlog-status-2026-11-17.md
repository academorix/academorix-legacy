# Landing: status of the owner's design review backlog, 17 Nov 2026

Source: `.claude/worktrees/DESIGN-REVIEW-BACKLOG.md` (batches 1 to 3, 34 items). Written by the landing lane on branch
`claude/landing-public-pages`. Evidence is a commit or a `file:line`; "browser" means Chromium against `next dev` on port 4082
at 1440 and 390 px, mouse never moved, frames kept in `LANDING-SCREENSHOTS-2026-11-16/fixes/backlog-*.png`. Where the lane
could not tell, the cell says "cannot tell". The design canvases and boards are not on this box.

Counts: done and proven 14, built but unverified 12, owner decision 3, waits for a board 5, not built 0 (34).

## Table

| Item | Status | Evidence |
|---|---|---|
| W1 every element moves, no hover | done and proven | `c87309f68` (enter runtime), `kit/enter-client.ts`, `styles/land/enter.css`. Browser (motion family below): every visible frame of /product/schedule (16), /product/front-desk (17 visible of 19), /product/enrolment (11) plays on its own after a scroll and has parts that move |
| W2 shadows and edges never cut | done and proven | `321ea1aed` `25c41debb` `029d075c1` `9c350e504` and groups A and B (`fffb9d4df` to `62bfcdfb1`); whole-site sweep 121 routes x 2 widths 0 findings (handover section 4); re-run on `/`, `/safety`, `/solutions/coaches`, `/solutions/families` after the H4 fix: 0 findings |
| W3 headroom header | done and proven | `c87309f68`, `shell/header.tsx:100` `useHeadroom`; measured at 1440 and 390, normal and reduced motion (scripts `m/head.mjs`, handover). Not re-run in this pass |
| W4 real company logos | owner decision | Google Calendar mark done (`kit/provider-marks.ts:59`); Microsoft 365, Entra, Workspace, Okta, OpenStreetMap, UAE PASS, Zendesk, Freshdesk, Tawk.to wait for official files (AGENTS.md "Provider marks", owner checklist) |
| W5 fewer Coming chips | owner decision | `49f72d441` (REMOVE rows), `84cf11cdc` inventory (`docs/plans/landing-coming-inventory-2026-11-17.md`): 17 ASK labels left as they are until the owner answers |
| W6 status page is not Coming | built but unverified | `lib/marketing/content/navigation.ts:287-289` and `:310` carry no `coming` field; no browser check of the footer |
| W7 Shop is day one | built but unverified | `593118e49` (Shop Live, Book a demo), `lib/marketing/content/addon-status-overlay.ts`, `scripts/addon-status.test.mjs` (not run here); Ops chip depends on the seeded rows |
| W8 related row, no Previous/Next | built but unverified | `593118e49` `components/land/util/related-products.tsx`, `e0ba846d4` deletes the dead cards; not looked at in a browser |
| H1 numbers and charts animate | done and proven | enter runtime count-up and draw-in; browser: counts run on the home page frames (the athlete card reads 34.82 after counting), chart lines marked `data-ld-draw` (`/` academy charts), ticks polled |
| H2 typed message and reply | done and proven | `sections/home/languages-client.tsx:155` `useChat`, `styles/land/home.css:3149`. Browser 1440 and 390: the notice types with a caret, Send presses, each phone shows typing dots, replies land in the family's language, no hover; reduced motion: settled end state at once (`data-motion-ready` never set). `backlog-H2-1440.png`, `backlog-H2-390-reduced.png` |
| H3 check mark drawn as a stroke | built but unverified | Ticks in frames draw as a stroke when the frame enters (`enter-client.ts:76` `isTick`, `:302`, `enter.css:129`); polled in the browser: stroke-dashoffset 1 to 0 in about 0.5 s, opacity 0 to 1. The "fault" the owner saw cannot be told without the board; the list checks in the persona cards (`land.css:1370`) are the brand's slanted bar, not a drawn tick |
| H4 one border only | done and proven | `854f373f7`: the Lift component and the captured lifted screen (a `.lk-lift` root) each drew a ring and a shadow; 8 nested lifts on `/`, 4 on `/safety`, 4 on `/solutions/coaches`. Zoomed crops before and after (`backlog-H3-coach-zoom-1440.png`, `backlog-H4-coach-lift-after-1440.png`). Whether this was the exact frame the owner meant cannot be told |
| H5 download apps band moves | done and proven | `sections/home/apps.tsx:101` (speed bars cross the row, button rises), `sections/apps/lead.tsx:76` (`data-ld-enter="mark"`), `sections/apps/store-badges.tsx:109` (stagger). Browser: home row plays; /download mark pops and the iPhone badge enters (iPhone user agent). `backlog-H5-home-1440.png`, `backlog-H5-download-1440.png`, `backlog-H5-download-ios-390.png` |
| S1 frames play, several elements move | done and proven | Schedule: all 16 frames played with 1 to 29 moving parts each (1440 and 390); sheet `backlog-S1-1440.png` (rows cascade, counts run, no hover) |
| S2 notification cards shadow cut | done and proven | W2 (sweep 0 findings), `fixes/shadow-schedule-*.png` |
| S3 Google Calendar and Microsoft 365 logos | owner decision | as W4: Google Calendar done, Microsoft 365 is plain text until the owner approves a file |
| F1 Close till shadow cut | done and proven | W2, `fixes/shadow-front-desk-closetill-*.png` |
| F2 animations depend on hover | done and proven | Front desk: 17 of 19 frames visible and played with moving parts at 1440 (the 2 without parts, kiosk-phone and drawer-phone, are the phone copies hidden at that width; at 390 the desktop copies are hidden instead); reduced motion settled |
| E1 enrolment hero edges cut | done and proven | W2, `fixes/shadow-enrolment-*.png` |
| E2 one kanban pattern | built but unverified | `e5f2a3bb8`, `kit/kanban.tsx`, `kit/kanban-client.tsx`, `styles/land/kanban.css`, boards in `lib/marketing/content/docs/land/modules.ts:884` and `:1064`; comparison with the console boards (ViewsRule, EnrolmentViews) waits for the boards; the card glide was not checked here |
| E3 registration form on a panel | built but unverified | `593118e49`, `docs/land/modules.ts:1195` `panel: true` |
| E4 signature drawn, then the Signed stamp | done and proven | `enter-client.ts:275`; browser 1440 and 390 on the waiver frame (`modules/enrolment-families-3`): the signature is written in real time over about 2.9 s, then the stamp lands (opacity 0 to 1, scale 1.35 to 1) and the "Signed" chip appears. `backlog-E4-1440.png` |
| E5 enrolment tiles | waits for a board | draft not on this box |
| E6 Previous and Next | built but unverified | as W8 |
| A1 whole phones in heroes | built but unverified | `593118e49` (add-on heroes), W2 phone-stage fixes; the hero phones at 390 on schedule and front-desk were checked by eye (handover); add-on heroes not looked at |
| A2 every hero has motion without hover | done and proven | All 16 add-on heroes change on their own after load (frame difference at 1440, mouse parked; `scripts` in scratchpad, not committed); viewed: Video analysis (tracks draw, players move, numbers 0 to 9 sprints, 3.1 km, 21.4 km/h count), Workforce (shifts snap in, counter rolls 21, open count 1 to 0), Shop. Product heroes: S1, F2 frames. `backlog-A2-video-load-1440.png`, `backlog-A2-workforce-load-1440.png`. Not viewed one by one: the other 13 |
| A3 Ads connector hero | waits for a board | redrawn hero and real logos (Google, Snapchat files absent) |
| A4 no Coming or Tell me when on add-ons | built but unverified | `addon-status-overlay.ts`, `593118e49`; the notify dialog words stay in `docs/land/addons-build.ts:76` for an add-on whose chip is Coming (none today) |
| A5 keep Showcase studio portraits | built but unverified | nothing to build; "one athlete character everywhere" cannot be told from the code |
| D1 ten products, new pages | waits for a board | no family page route, no `/product/community|desk|video|planner`, `/product/front-desk` is not redirected (`lib/marketing/product-bar.ts:173`); lockups exist (`kit/family.tsx`) |
| D2 Workforce and Inventory | built but unverified | `593118e49`, `components/land/sections/addons/workforce/index.tsx`, redirect `next.config.mjs:104`, `docs/land/addons-pages-studio.ts:392` |
| D3 work-surface frames | waits for a board | frames are recaptured from redrawn boards |
| D4 Venue 3D hero | waits for a board | `LandModuleVenueP1` not on the box |
| D5 one kanban pattern | built but unverified | as E2 |

## Findings of the motion family check (browser, this pass)

- Fixed: H4 double border `854f373f7`.
- Not fixed, recorded: on first paint an above-the-fold entrance (the Workforce rota, the Video hero, the download mark) shows its
  settled state for the time hydration takes, then hides and replays: a visible blink on page load (in `next dev`, 0.3 to 0.8 s;
  the production build hydrates faster, not measured). The cause is `data-motion-ready` being set after hydration
  (`kit/motion-client.tsx`). The fix is to set the flag in the document before first paint (root layout), which is a shell change
  and was left to the lane that owns `shell/**`.
- Reduced motion: no `data-motion-ready`, nothing hidden, settled state on H2, E4, F2 and the home page.

## Next family

Content and status family: W6, W7, W8, E6, E3, A4, D2 in one browser pass (footer link without a chip, Shop and add-on chips,
the related row at the foot of ten product pages, the enrolment form panel, the Workforce page and its redirect). After that the
kanban E2 and D5 (card glide, phone tabs) against the console pattern once the boards arrive, then A1 phones in heroes.

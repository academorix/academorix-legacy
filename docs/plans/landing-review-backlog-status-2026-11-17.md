# Landing: status of the owner's design review backlog, 17 Nov 2026

Source: `.claude/worktrees/DESIGN-REVIEW-BACKLOG.md` (batches 1 to 3, 34 items). Written by the landing lane on branch
`claude/landing-public-pages`. Evidence is a commit or a `file:line` (line numbers of `kit/enter-client.ts` move, so it is named by function); "browser" means Chromium against `next dev` on port 4082
at 1440 and 390 px, mouse never moved, frames kept in `/work/repos/academorix/.claude/worktrees/LANDING-SCREENSHOTS-2026-11-16/fixes/backlog-*.png` (outside the git worktree). Where the lane
could not tell, the cell says "cannot tell". The design canvases and boards are not on this box.

Counts: done and proven 24, built but unverified 2 (H3, A5), owner decision 3, waits for a board 5, not built 0 (34).

## Table

| Item | Status | Evidence |
|---|---|---|
| W1 every element moves, no hover | done and proven | `c87309f68` (enter runtime), `kit/enter-client.ts`, `styles/land/enter.css`. Browser (motion family below): every visible frame of /product/schedule (16), /product/front-desk (17 visible of 19), /product/enrolment (11) plays on its own after a scroll and has parts that move |
| W2 shadows and edges never cut | done and proven | `321ea1aed` `25c41debb` `029d075c1` `9c350e504` and groups A and B (`fffb9d4df` to `62bfcdfb1`); whole-site sweep 121 routes x 2 widths 0 findings (handover section 4); re-run on `/`, `/safety`, `/solutions/coaches`, `/solutions/families` after the H4 fix: 0 findings |
| W3 headroom header | done and proven | `c87309f68`, `shell/header.tsx:100` `useHeadroom`; measured at 1440 and 390, normal and reduced motion (scripts `m/head.mjs`, handover). Not re-run in this pass |
| W4 real company logos | owner decision | Google Calendar mark done (`kit/provider-marks.ts:59`); Microsoft 365, Entra, Workspace, Okta, OpenStreetMap, UAE PASS, Zendesk, Freshdesk, Tawk.to wait for official files (AGENTS.md "Provider marks", owner checklist) |
| W5 fewer Coming chips | owner decision | `49f72d441` (REMOVE rows), `84cf11cdc` inventory (`docs/plans/landing-coming-inventory-2026-11-17.md`): 17 ASK labels left as they are until the owner answers |
| W6 status page is not Coming | done and proven | Browser (family pass 2): the footer "System status" links to `https://status.academorix.com` (new tab, external mark) with no chip at 1440 (`backlog-W6-footer-1440.png`); at 390 the footer is an accordion, DOM checked: no chip text beside it. Source `navigation.ts:287-289`, `:310`. No code change needed |
| W7 Shop is day one | done and proven | Browser at 1440 and 390: `/pricing/add-ons/shop`, `/product/shop`, the hub and the product bar carry no "Coming" or "Tell me when"; the hero actions are Book a demo. `593118e49`, `addon-status-overlay.ts`. Open: the captured frames `pricing/apps-add-ons` (Apps and WhatsApp number show "Coming") and `tours-grow/apps-hero` (Own domain, Live streaming show "Coming") still carry the old board text: recapture owed (canvas not on the box) |
| W8 related row, no Previous/Next | done and proven | Browser: 19 product pages end with one row of three plain cards and the group link, no Previous or Next (the home page "Previous 1 of 6 Next" is the sport-card carousel, not a product page); `backlog-W8-related-1440.png`, `backlog-W8-related-390.png` (cards stack at 390). Copy question for the design lane: the heading reads "Keep exploring Run the day" (`docs/site.ts:524` template plus the group name); an English change needs a translation delta |
| H1 numbers and charts animate | done and proven | enter runtime count-up and draw-in; browser: counts run on the home page frames (the athlete card reads 34.82 after counting), chart lines marked `data-ld-draw` (`/` academy charts), ticks polled |
| H2 typed message and reply | done and proven | `sections/home/languages-client.tsx:155` `useChat`, `styles/land/home.css:3149`. Browser 1440 and 390: the notice types with a caret, Send presses, each phone shows typing dots, replies land in the family's language, no hover; reduced motion: settled end state at once (`data-motion-ready` never set). `backlog-H2-1440.png`, `backlog-H2-390-reduced.png` |
| H3 check mark drawn as a stroke | built but unverified | Ticks in frames draw as a stroke when the frame enters (`isTick` and the check-mark pass in `kit/enter-client.ts`, `styles/land/enter.css` `data-ld-draw="tick"`); polled in the browser: stroke-dashoffset 1 to 0 in about 0.5 s, opacity 0 to 1. The "fault" the owner saw cannot be told without the board; the list checks in the persona cards (`land.css:1370`) are the brand's slanted bar, not a drawn tick |
| H4 one border only | done and proven | `854f373f7`: the Lift component and the captured lifted screen (a `.lk-lift` root) each drew a ring and a shadow; 8 nested lifts on `/`, 4 on `/safety`, 4 on `/solutions/coaches`. Zoomed crops before and after (`backlog-H3-coach-zoom-1440.png`, `backlog-H4-coach-lift-after-1440.png`). Whether this was the exact frame the owner meant cannot be told |
| H5 download apps band moves | done and proven | `sections/home/apps.tsx:101` (speed bars cross the row, button rises), `sections/apps/lead.tsx:76` (`data-ld-enter="mark"`), `sections/apps/store-badges.tsx:109` (stagger). Browser: home row plays; /download mark pops and the iPhone badge enters (iPhone user agent). `backlog-H5-home-1440.png`, `backlog-H5-download-1440.png`, `backlog-H5-download-ios-390.png` |
| S1 frames play, several elements move | done and proven | Schedule: all 16 frames played with 1 to 29 moving parts each (1440 and 390); sheet `backlog-S1-1440.png` (rows cascade, counts run, no hover) |
| S2 notification cards shadow cut | done and proven | W2 (sweep 0 findings), `fixes/shadow-schedule-*.png` |
| S3 Google Calendar and Microsoft 365 logos | owner decision | as W4: Google Calendar done, Microsoft 365 is plain text until the owner approves a file |
| F1 Close till shadow cut | done and proven | W2, `fixes/shadow-front-desk-closetill-*.png` |
| F2 animations depend on hover | done and proven | Front desk: 17 of 19 frames visible and played with moving parts at 1440 (the 2 without parts, kiosk-phone and drawer-phone, are the phone copies hidden at that width; at 390 the desktop copies are hidden instead); reduced motion settled |
| E1 enrolment hero edges cut | done and proven | W2, `fixes/shadow-enrolment-*.png` |
| E2 one kanban pattern | done and proven | Browser (family pass 3) on `/product/enrolment`: both boards are the one `kit/kanban.tsx` pattern (column heads with counts, 3 px bar, equal cards, 16 px between columns). 1440: the board is armed before it is in view (the card lifted in its old column, a dashed gap, the old counts), plays once when half in view (card glides, Trial done 3 to 2 and Offer sent 1 to 2 on both boards, the cards under the gap glide up), then settles; `data-kb` armed, playing, settled, never again. 390: one column at a time, 4 column tabs, a tab click scrolls the strip and `aria-current` follows, a swipe moves it back, counts final, no page scroll sideways. Reduced motion (1440 and 390): settled at once with the final counts. `backlog-E2-trial-1440.png`, `backlog-E2-board-390.png`. The hero board is hidden at 390 on purpose (the phone keeps its own composition). Comparison with the console boards ViewsRule and EnrolmentViews still needs the boards |
| E3 registration form on a panel | done and proven | Browser at 1440 and 390: "Registration you review, not retype" sits on a white surface panel with a hairline and its shadow on the page ground (`mod-figs is-panel`, `docs/land/modules.ts:1195`); `backlog-E3-panel-1440.png`, `backlog-E3-panel-390.png` |
| E4 signature drawn, then the Signed stamp | done and proven | the signature pass in `kit/enter-client.ts` (`data-ld-draw="sign"`, then the stamp); browser 1440 and 390 on the waiver frame (`modules/enrolment-families-3`): the signature is written in real time over about 2.9 s, then the stamp lands (opacity 0 to 1, scale 1.35 to 1) and the "Signed" chip appears. `backlog-E4-1440.png` |
| E5 enrolment tiles | waits for a board | draft not on this box |
| E6 Previous and Next | done and proven | as W8 (enrolment and schedule rows checked at 390) |
| A1 whole phones in heroes | done and proven | `6d3256456` and the shared rule commit after it (`--ao-phone-ratio`, width capped to the column, SMS and Store app phones brought to the same rule): the WhatsApp hero phone was 340 x 740 (1 : 2.17) but at 390 px wide 326 x 740 (1 : 2.27, too long); the height now follows the width (`aspect-ratio`), 1 : 2.17 at 360, 390, 600, 1024 and 1440 px. Measured for the three heroes with a phone (WhatsApp, SMS sender, Store app) at five widths: whole, no clip by any ancestor, 30 to 48 px inside the hero foot at 1440, no sideways scroll; the other 13 heroes viewed in a sheet at 390 and 1440 (`backlog-A1-heroes-390.png`, `backlog-A1-heroes-1440.png`, `backlog-A1-whatsapp-after-390.png`). Shadow sweep 0 findings (3 heroes and `/product/enrolment`, 1440 and 390) |
| A2 every hero has motion without hover | done and proven | All 16 add-on heroes change on their own after load (frame difference at 1440, mouse parked; `scripts` in scratchpad, not committed); viewed: Video analysis (tracks draw, players move, numbers 0 to 9 sprints, 3.1 km, 21.4 km/h count), Workforce (shifts snap in, counter rolls 21, open count 1 to 0), Shop. Product heroes: S1, F2 frames. `backlog-A2-video-load-1440.png`, `backlog-A2-workforce-load-1440.png`. Not viewed one by one: the other 13 |
| A3 Ads connector hero | waits for a board | redrawn hero and real logos (Google, Snapchat files absent) |
| A4 no Coming or Tell me when on add-ons | done and proven | Browser at 1440 and 390 on 16 add-on pages: no "Coming", "Tell me when" or "on the way" in the page text; hero actions are Book a demo (checked Shop, WhatsApp number, Ads connector, Live streaming, Showcase studio, Workforce). `593118e49`, `addon-status-overlay.ts` |
| A5 keep Showcase studio portraits | built but unverified | nothing to build; "one athlete character everywhere" cannot be told from the code |
| D1 ten products, new pages | waits for a board | no family page route, no `/product/community|desk|video|planner`, `/product/front-desk` is not redirected (`lib/marketing/product-bar.ts:173`); lockups exist (`kit/family.tsx`) |
| D2 Workforce and Inventory | done and proven | Browser: `/pricing/add-ons/operations` answers 308 to `/pricing/add-ons/workforce` (also with `/ar`); title "Workforce: The week, staffed"; no "Operations" on the add-on pages or the hub (4 "Workforce"); the Workforce page says "Stock and equipment are in Inventory, on every plan"; `593118e49`, `next.config.mjs:104` |
| D3 work-surface frames | waits for a board | frames are recaptured from redrawn boards |
| D4 Venue 3D hero | waits for a board | `LandModuleVenueP1` not on the box |
| D5 one kanban pattern | done and proven | as E2 (one pattern, no second kanban in `components/land`: only `kit/kanban.tsx` draws a board); closes E2 on the web side |

## Findings of the motion family check (browser, this pass)

- Fixed: H4 double border `854f373f7`.
- Not fixed, recorded: on first paint an above-the-fold entrance (the Workforce rota, the Video hero, the download mark) shows its
  settled state for the time hydration takes, then hides and replays: a visible blink on page load (in `next dev`, 0.3 to 0.8 s;
  the production build hydrates faster, not measured). The cause is `data-motion-ready` being set after hydration
  (`kit/motion-client.tsx`). The fix is to set the flag in the document before first paint (root layout), which is a shell change
  and was left to the lane that owns `shell/**`.
- Reduced motion: no `data-motion-ready`, nothing hidden, settled state on H2, E4, F2 and the home page.

## Findings of the content and status pass (browser, port 4083)

- No code defect found in W6, W7, W8, E6, E3, A4, D2; no commit besides this doc.
- Page-level "Coming" chips that remain are the ASK labels left on purpose (W5): QuickBooks, Xero, Odoo, TikTok, Zendesk,
  Freshdesk, Tawk.to, WordPress and Shopify, Google Play, Media day portraits, ZATCA e-invoices.
- Captured frames that still draw "Coming" for day-one things (recapture when the corrected boards arrive): `pricing/apps-add-ons`,
  `pricing/billing-usage`, `tours-grow/apps-hero`, `tours-grow/websites-overview-2|3`, `websites-editor-1|2|3`,
  `tours-grow/marketing-journeys-2`, `marketing-next-1|2|3`, `modules/staff-hero`, `staff-workforce-1|2|3`, `staff-photos-3`,
  `front-desk-approvals-3`, `tours-run/fin-hero`, `fin-books-2`. Never hand-edited.

## Owed to the design lane (cannot be fixed on this box)

1. Copy question: the related row's heading reads "Keep exploring Run the day" (template "Keep exploring {group}" in
   `lib/marketing/content/docs/site.ts:524` plus the group name from the product bar). It reads as a clash of a verb and a title;
   a change needs the design lane's wording and then a translation delta for the twelve languages.
2. Captured frames that still draw "Coming" for things that ship on day one (they are generated from the boards, never hand
   edited; recapture needs the design canvas): `pricing/apps-add-ons`, `pricing/billing-usage`, `tours-grow/apps-hero`,
   `tours-grow/websites-overview-2|3`, `websites-editor-1|2|3`, `tours-grow/marketing-journeys-2`, `marketing-next-1|2|3`,
   `modules/staff-hero`, `staff-workforce-1|2|3`, `staff-photos-3`, `front-desk-approvals-3`, `tours-run/fin-hero`, `fin-books-2`.

## Next family

Nothing left that a browser can settle without a board except two rows: H3 (the check mark fault, needs the board) and A5 (one
athlete character, a design answer). Recommended next: a right-to-left pass (Arabic at 390 and 1440 for the kanban, the related
row, the WhatsApp hero and the home chat; this box has no Arabic font, so the build box must install one first), and the first
paint blink on above-the-fold entrances (shell lane). E5, A3, D1, D3, D4 and the frame recapture wait for the boards.

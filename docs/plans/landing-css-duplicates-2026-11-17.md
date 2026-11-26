# Landing CSS duplicates, 17 Nov 2026

Task P3 of `docs/plans/landing-kit-sweep-2026-11-17.md`. The plan's 58 groups and 321 lines came from a heuristic. The strict proof
(`node apps/web/scripts/css-cascade-proof.mjs --merge-candidates`) rates the 153 duplicate groups on the tree of 17 Nov as
16 safe (76 lines), 103 unproven (644 lines) and 34 clash (279 lines). Only groups rated safe, and only when the cascade proof
of the merged files returned exit 0, were merged.

## Merged (two commits, 9 groups, 56 lines out)

- `land.css` with `modules.css` and `integrations.css`: `.fr-cap` and `.ld-cap` (rule and `::before`), the Arabic display font group
  (`.ld-plan-n`, `.ld-compare thead th`, `.mod-sec.is-bold .mod-case-t .ld-h2`), `.ld-yes svg` with `.dt-sync td:nth-child(2) svg`.
- `trust.css` (`.tr-rules`, `.tr-clist`, `.tr-who4` list svg; `.tr-row` with `.tr-split`), `orgs.css` (`.en-w-dot > .en-w-drop` with
  `.en-tw.setup .en-tw-v`), `integrations.css` with `oversight.css` (`.ig-points span` with `.ov-aud > li > span:last-child`), and
  `.dt-inv-who small` with `.dt-log li small`.

Each batch: `css-cascade-proof.mjs` (original styles against working styles) exit 0, and a computed-style comparison in Chromium of
26 pages at 1440 and 390 wide (about 70,000 elements per width pair, 58 properties, rects, `::before` and `::after`) identical,
plus `html-snapshot.mjs` of the first 11 pages taken before the first edit (a CSS-only merge cannot change server-rendered HTML, so
this step proved nothing for CSS and is dropped from the recipe in `apps/web/AGENTS.md`). The comparer used for the batches was a
scratch script; it is now in the repo as `apps/web/scripts/computed-style-compare.mjs` (record and compare modes, with a unit test).

The 26 pages of the first two batches, each at 1440 and 390 wide: `/`, `/pricing`, `/product/schedule`, `/product/front-desk`,
`/product/enrolment`, `/sports/football`, `/about`, `/contact`, `/security`, `/ar`, `/ru/pricing`, then `/trust`,
`/trust/data-residency`, `/safety`, `/integrations`, `/integrations/stripe`, `/oversight`, `/enterprise`, `/resources`,
`/pricing/add-ons/live-streaming`, `/pricing/add-ons/video-analysis`, `/pricing/add-ons/ads-connector`,
`/pricing/add-ons/sms-sender`, `/founding`, `/white-label`, `/pricing/add-ons`.

Arabic coverage of the Arabic display font group (`.ld-plan-n`, `.ld-compare thead th`, `.mod-sec.is-bold .mod-case-t .ld-h2`):
`/ar` renders `.ld-plan-n` and `.ld-compare`, so those two were covered in Arabic by the browser comparison. `.mod-case-t` renders on
`/ar/product/schedule` and `/ar/product/front-desk`, which were not among the 26 pages: that selector is not covered by the browser
comparison in Arabic; it is covered by the static cascade proof (exit 0). The `company.css` batch was compared on `/ar/about`. One run showed a transient extra element on
`/ru/pricing` at 390; a rerun was identical.

## Safe by the listing, refused by the proof (left as they are)

The listing rates what sits between members; it does not check the members against each other after the merge. The proof does:

- `.ig-cell p` with `.ig-box p` (`integrations.css`): exit 1, `font-size` against `line-height` read as one family (the proof is
  conservative about sibling longhands of `font`). Values are identical; a human can accept it.
- `.rs-card:hover h2/h3` with `.rs-tpl:hover h3, .rs-rel:hover h3` (`library.css`): exit 1, a shorthand `text-decoration` would move
  ahead of `text-decoration-thickness` on an h3 that sits inside both a card and a template. Real only if such nesting exists.

## Safe, merged in the continuation (17 Nov, late)

- `company.css:61 [lang="ar"] .co-hx-quote` with `:260 [lang="ar"] .ld-co-pull q`: 6 lines out. Cascade proof exit 0 (0 edited), computed-style
  comparison of `/about`, `/ar/about`, `/ru/about`, `/careers`, `/contact`, `/ar`, `/pricing` at 1440 and 390 identical (34,026 elements).

## Safe, not merged (files other agents were editing or that this task was told not to touch)

Each is a one-line merge with the same method; a later pass does them once the files are free.

- `addons-developer-tools.css:1312 .ao-ls-facts li` with `:1928 .ao-ad-card li span:last-child`.
- `addons-developer-tools.css:67 :root:not(.dark, [data-theme="dark"]) .ao-night` with `:77 .ao-panel` (move the comment above `.ao-panel`).
- `addons-sms-sender.css:3418 .ao-va-ln .n` with `:3436 .ao-va-mk .t`.
- `home.css:2492 .h3l-d3n .b` with `:2540 .h3l-d4c .cc b`.

Lines saved so far: 56 + 6 = 62. The unproven groups (103 in all, the 45 largest listed below) are left for a human decision.

## Unproven groups (103; the 45 largest, six lines or more, are listed; only different class names in the way: the markup decides)

Not merged, not yet reviewed by reading. Groups of six lines or more, by size. A group that sets only a font family on `[lang="ar"]`
selectors, or only a grid or flex shell on selectors of components that never nest, is the likely candidate; a human confirms
the markup first. The full list: `node apps/web/scripts/css-cascade-proof.mjs --merge-candidates --list`.

- 9 x 3 = 24 lines, 5 file(s): display:flex; flex-direction:column; gap:10px
  land/tours-grow.css:31 .tg-hero-works | land/tours-grow.css:100 .tg-block | land/tours-grow.css:168 .tg-files | land/trust.css:1396 .tm-pop | land/library.css:358 .rs-cb
- 6 x 4 = 20 lines, 3 file(s): display:grid; grid-template-columns:minmax(0, 1fr); gap:32px; align-items:start
  land/oversight.css:954 .ov-asked | land/oversight.css:1003 .ov-talk | land/oversight.css:1130 .ov-stage-g | land/orgs.css:1398 .en-sec-g | land/orgs.css:1716 .en-talk
- 4 x 6 = 18 lines, 3 file(s): display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:24px; margin:0; padding:0; list-style:none
  land/modules.css:449 .mod-says | land/sports.css:318 .sp-ph3 | land/sports.css:353 .sp-grid | land/addons.css:305 .ao-rel-grid
- 7 x 3 = 18 lines, 4 file(s): display:flex; align-items:center; gap:8px
  land/orgs.css:1491 .en-where-t | land/sports.css:218 .sp-lift-head | land/trust.css:1402 .tm-pop-h | land/addons-developer-tools.css:285 .ao-dx-sys-n | land/addons-developer-tools.css:657 .ao-dx-track
- 5 x 4 = 16 lines, 4 file(s): display:flex; align-items:center; justify-content:space-between; gap:10px
  land/addons.css:1100 .ao-pw-runs .a | land/addons-showcase-studio.css:1388 .ao-sh-ho-h | land/addons-own-domain.css:438 .ao-od-rt | land/addons-developer-tools.css:466 .ao-dx-krow .top | land/addons-developer-tools.css:682 .ao-dx-ract
- 5 x 3 = 12 lines, 2 file(s): font-family:var(--font-arabic); letter-spacing:0; text-transform:none
  land.css:2028 [lang="ar"] .ld-annc-tag | land.css:3171 [lang="ar"] .lk-pbar-ml | land.css:3599 [lang="ar"] .lk-next-dir | land/oversight.css:369 [lang="ar"] .ov-pain-k | land/oversight.css:776 [lang="ar"] .ov-also-l
- 4 x 4 = 12 lines, 4 file(s): display:flex; align-items:center; justify-content:space-between; gap:8px
  land/integrations.css:677 .ig-cell-f | land/orgs.css:500 .en-ac-top | land/addons.css:775 .ao-pw-r1 | land/addons-developer-tools.css:1551 .ao-ls-ct
- 4 x 4 = 12 lines, 4 file(s): display:flex; flex-direction:column; align-items:flex-start; gap:20px
  land/oversight.css:186 .ov-hero-text | land/modules.css:310 .mod-duo-t | land/orgs.css:269 .en-hero-text | land/addons-white-label.css:903 .ao-wl-chg
- 3 x 6 = 12 lines, 3 file(s): display:flex; flex-direction:column; gap:12px; margin:0; padding:0; list-style:none
  land/oversight.css:729 .ov-ck | land/modules.css:87 .mod-checks | land/addons-own-domain.css:261 .ao-od-cnames
- 4 x 4 = 12 lines, 3 file(s): display:flex; flex-wrap:wrap; align-items:center; gap:8px
  land/oversight.css:843 .ov-case-meta | land/addons.css:65 .ao-id-row | land/addons.css:344 .ao-rel-top | land/addons-developer-tools.css:2351 .ao-bg-cs
- 4 x 4 = 12 lines, 3 file(s): display:flex; align-items:center; justify-content:space-between; gap:12px
  land/oversight.css:927 .ov-st-top | land/oversight.css:979 .ov-plan-h | land/addons-own-domain.css:586 .ao-od-cf | land/addons-developer-tools.css:427 .ao-dx-ph
- 5 x 3 = 12 lines, 5 file(s): display:flex; flex-direction:column; gap:16px
  land/oversight.css:966 .ov-asked-l | land/modules.css:515 .mod-ck-col | land/coach-studio.css:805 .csl-blocks | land/trust.css:929 .tr-clist | land/flows.css:598 .pay-form
- 3 x 6 = 12 lines, 2 file(s): display:flex; flex-wrap:wrap; gap:8px; margin:0; padding:0; list-style:none
  land/tours-grow.css:42 .tg-tiles | land/tours-grow.css:466 .tg-ww-p | land/addons.css:180 .ao-chips
- 4 x 4 = 12 lines, 2 file(s): display:grid; grid-template-columns:minmax(0, 5fr) minmax(0, 7fr); gap:56px; align-items:center
  land/library.css:1681 .rs-thead-g | land/library.css:1786 .rs-useit | land/addons-developer-tools.css:1298 .ao-ls-wgrid | land/addons-developer-tools.css:1976 .ao-ad-cgrid
- 2 x 11 = 11 lines, 2 file(s): position:absolute; top:50%; inset-inline-end:12px; display:grid; place-items:center; width:36px; height:36px; 
  land.css:2041 .ld-annc-x | land/founding.css:199 .fd-x
- 2 x 11 = 11 lines, 2 file(s): position:absolute; bottom:-3px; inset-inline-end:-3px; display:grid; place-items:center; width:18px; height:18
  land/home.css:278 .hp-vf | land/roles.css:208 .ro-vf
- 3 x 5 = 10 lines, 2 file(s): position:absolute; inset:0; width:100%; height:100%; overflow:visible
  land/coach-studio.css:125 .csl-lines | land/trust.css:38 .tm-svg | land/trust.css:1103 .dr-svg
- 2 x 10 = 10 lines, 2 file(s): display:flex; flex-direction:column; gap:8px; align-self:flex-start; max-width:92%; padding:12px; border-radiu
  land/flows.css:175 .ld-ans | land/help-chat.css:226 .hc-ans
- 4 x 3 = 9 lines, 3 file(s): display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:16px
  land.css:1724 .ld-fgrid2 | land.css:3531 .lk-next-grid | land/integrations.css:741 .ig-next-grid | land/modules.css:675 .mod-next-grid
- 4 x 3 = 9 lines, 4 file(s): display:flex; flex-direction:column; gap:12px
  land/library.css:1090 .rs-callout ul | land/flows.css:603 .pay-load | land/addons-own-domain.css:639 .ao-od-sfr | land/help-chat.css:208 .hc-turn
- 3 x 4 = 8 lines, 3 file(s): display:flex; flex-direction:column; gap:4px; min-width:0
  land.css:579 .ld-mcol | land/coach-studio.css:727 .csl-pstep | land/states.css:201 .st-fail-t
- 3 x 4 = 8 lines, 3 file(s): display:flex; flex-direction:column; gap:2px; min-width:0
  land.css:672 .ld-fcol | land/kanban.css:109 .kb-s-who | land/orgs.css:369 .en-kv
- 3 x 4 = 8 lines, 2 file(s): display:grid; grid-template-columns:minmax(0, 5fr) minmax(0, 7fr); gap:64px; align-items:center
  land/integrations.css:135 .ig-hero-grid | land/integrations.css:690 .ig-ctl | land/tours-grow.css:221 .tg-list-g
- 3 x 4 = 8 lines, 3 file(s): display:flex; flex-direction:column; align-items:flex-start; gap:16px
  land/oversight.css:110 .ov-head | land/modules.css:570 .mod-case-top | land/flows.css:556 .pay-head
- 3 x 4 = 8 lines, 2 file(s): display:flex; align-items:center; gap:8px; min-width:0
  land/pricing.css:389 .am-r | land/orgs.css:538 .en-ac-row | land/orgs.css:626 .en-ac-t
- 3 x 4 = 8 lines, 3 file(s): padding:0; border:0; max-inline-size:none; grid-column:auto
  land/addons-own-domain.css:75 .ao-od-hero .ao-cap-p | land/addons-white-label.css:272 .ao-wl-hero .ao-cap-p | land/addons-email-sender.css:284 .ao-em-hero .ao-cap-p
- 2 x 7 = 7 lines, 2 file(s): display:flex; flex-wrap:wrap; align-items:center; gap:10px; margin:0; font:500 14px/1.3 var(--font-sans); colo
  land/modules.css:41 .mod-label | land/sports.css:120 .sp-label
- 2 x 7 = 7 lines, 2 file(s): display:flex; align-items:flex-start; gap:10px; padding:10px 12px; border-radius:var(--radius); font-size:13.5
  land/flows.css:251 .ld-chat-note | land/help-chat.css:288 .hc-note
- 2 x 6 = 6 lines, 2 file(s): font-family:var(--font-arabic-display); font-style:normal; font-weight:800; text-transform:none; line-height:1
  land.css:381 [lang="ar"] :is(.ld-hero-t, .l | land/oversight.css:86 [lang="ar"] .ov-h1
- 2 x 6 = 6 lines, 1 file(s): content:""; position:absolute; inset-inline:0; top:0; height:4px; background:var(--mark)
  land.css:648 .ld-fcard::before | land.css:2268 .lk-mfeat::before
- 3 x 3 = 6 lines, 3 file(s): display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:24px
  land.css:1288 .ld-fgrid | land/home.css:857 .ha-roles | land/library.css:597 .rs-rels
- 2 x 6 = 6 lines, 1 file(s): display:flex; flex-direction:column; gap:4px; margin:0; padding:0; list-style:none
  land.css:2136 .lk-mlist | land.css:2971 .lk-pbar-mlist
- 2 x 6 = 6 lines, 2 file(s): display:flex; flex-direction:column; gap:2px; margin:0; padding:0; list-style:none
  land.css:3328 .lk-foot .ld-fcol ul | land/orgs.css:1154 .en-prows
- 2 x 6 = 6 lines, 2 file(s): display:flex; flex-wrap:wrap; align-items:center; gap:10px; font:500 14px/1.3 var(--font-sans); color:var(--mu
  land/integrations.css:16 .ig-label | land/trust.css:879 .tr-label
- 3 x 3 = 6 lines, 3 file(s): display:flex; align-items:center; gap:10px
  land/integrations.css:348 .hb-r li | land/coach-studio.css:909 .csl-tl | land/addons-developer-tools.css:2140 .ao-bg-ch
- 3 x 3 = 6 lines, 3 file(s): display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:16px
  land/integrations.css:696 .ig-three | land/modules.css:321 .mod-cards | land/trust.css:456 .tm-list
- 2 x 6 = 6 lines, 2 file(s): content:""; width:9px; height:17px; background:var(--mark); transform:skewX(var(--lean)); flex:none
  land/oversight.css:56 .ov-label::before | land/orgs.css:90 .en-label::before
- 3 x 3 = 6 lines, 2 file(s): display:grid; grid-template-columns:minmax(0, 1fr); gap:24px
  land/oversight.css:174 .ov-hero-top | land/oversight.css:797 .ov-case | land/orgs.css:844 .en-chart-h
- 3 x 3 = 6 lines, 1 file(s): display:grid; grid-template-columns:minmax(0, 1fr); gap:28px
  land/oversight.css:555 .ov-cmp | land/oversight.css:692 .ov-built | land/oversight.css:703 .ov-cols
- 3 x 3 = 6 lines, 3 file(s): display:flex; flex-direction:column; gap:4px
  land/modules.css:283 .mod-figure figcaption | land/kanban.css:36 .kb-page | land/trust.css:1433 .tm-pop-f
- 2 x 6 = 6 lines, 2 file(s): display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:16px; margin:0; padding:0; list-style:none
  land/platform.css:87 .pf-grid | land/tours-grow.css:476 .tg-cards
- 3 x 3 = 6 lines, 2 file(s): position:absolute; inset:0; pointer-events:none
  land/coach-studio.css:120 .csl-marks | land/addons-white-label.css:336 .ao-wl-deco | land/addons-white-label.css:495 .ao-wl-sense
- 3 x 3 = 6 lines, 3 file(s): display:flex; flex-direction:column; gap:8px
  land/orgs.css:1771 .en-acad | land/trust.css:360 .tm-rows | land/addons-own-domain.css:573 .ao-od-cl
- 3 x 3 = 6 lines, 2 file(s): display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:32px
  land/trust.css:633 .tr-says | land/library.css:1189 .rs-trio | land/library.css:1713 .rs-pages
- 3 x 3 = 6 lines, 1 file(s): display:block; font-size:13px; color:var(--muted)
  land/addons-showcase-studio.css:1779 .ao-ops-who small | land/addons-showcase-studio.css:2065 .ao-ops-t .m | land/addons-showcase-studio.css:2165 .ao-ops-sr .m

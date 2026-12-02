# `/ai`: the Academorix AI journey (notes and proposal)

Written before building, 2026-11-14. The brief asked for these notes in `components/marketing/ai/`;
they live here because `components/marketing` is deleted at the end of the landing revamp and the
new page is built in the "ai" area slots of the 2026-11 foundation (`components/land/sections/ai`,
`lib/marketing/content/{schema,docs,ar,ru}/land/ai.ts`, `apps/academorix/cms/src/constants/schema-types/sections/land/ai.constant.ts`,
`src/styles/land/ai.css`), handed over by the landing revamp session.

## 1. Today's `/ai` page, and what is weak

**Where it lives.** `src/app/[locale]/ai/page.tsx` → `pageRoute("ai")` → the Sanity `page` document
`page-ai` (`src/constants/marketing/content/docs/ai.constant.ts`), one section `aiEngine`, drawn by the legacy renderer
(`components/marketing/ai/sections.tsx`): a hero, the engine, a "data out" grid of six output cards.

**How the engine works.** `engine-section.tsx` is one client component holding all eight phases:

- *Sticky phases.* At `lg`+ a three-column grid: a sticky numbered index (in-page links), a sticky
  illustration in the middle (`top-24`, `h-[calc(100vh-8rem)]`), and one phase card per ~78vh on the
  end side. Below `lg` the index becomes a sticky, horizontally scrolling chip row and every card
  carries its own static copy of the illustration.
- *Scroll linkage.* An `IntersectionObserver` with `rootMargin: -45% 0px -45% 0px` sets the active
  phase when a card crosses the middle band; the index and the chip row follow (`aria-current="step"`);
  the active chip is scrolled into view (smooth unless reduced motion). Old anchors
  (`#coach-assistant`, `#principles` …) are mapped onto the new ones on load.
- *Isometric layers.* `engine-illustration.tsx` is a hand-built SVG: five stacked 2:1 isometric
  slabs (signals → context → weighting → drafting → checks), a learning loop up the trailing side and a
  dashed "safety shell"; `step` 1–8 lights one slab in volt with a Gaussian-blur glow, 8 lights all.
  RTL mirrors the geometry with a `mirror(x)` helper so the flow runs down the leading side.
- *Motion.* Only CSS: dashed arrows flow (`engine-flow` in `src/styles/globals.css`, 1.1 s linear
  infinite) and `transition-opacity` on the slabs. Reduced motion stops the dashes and the
  transitions; the page stays complete because every phase is text in the DOM.
- *Performance.* Light (SVG, no images, no canvas), but the whole engine, its text and eight extra
  SVG copies for phones are rendered inside one client component, so all of it hydrates.

**What is weak.**

1. It explains only the engine. The Assistant, agents, the vision system, the academy's controls and
   the family's access log are missing or reduced to a grid of six cards at the end.
2. The picture does not show data. A stack of abstract slabs lights up; nothing moves through it,
   nothing is removed, nothing comes out. It is also close to the reference's own visual idea (an
   isometric stack), not our brand's (the slanted speed bars).
3. No people and no place. There is no academy, no session, no coach, no child; it reads like an
   infrastructure page, not like a day at an academy.
4. Copy contradicts the owner's decisions: "Off until an owner or admin switches it on" and "Beta"
   framing, while every AI feature launches on day 1 (owner, 2026-11-12 and again 2026-11-14).
5. Brand breaks: the "Ask the assistant" card uses a `sparkles` icon (forbidden for AI), and the slab
   glow is a blur filter rather than the brand's lime-and-bars language.
6. A lot of empty scrolling: each phase card sits alone in 78vh; on phones the same picture repeats
   eight times.
7. A language switch drops the section the reader was on.

## 2. The references, and what we borrow

Read with a fetch agent and inspected in the browser (2026-11-14).

**fin.ai/ai-engine.** Hero, five numbered pipeline phases plus two always-on tracks, an FAQ that
answers objections, the two calls to action again at the end. Desktop: a sticky numbered index, a
sticky half-width panel (`sticky top-[70px] h-[calc(100vh-70px)] w-1/2`) holding one technical SVG
per phase (seven `<img>` SVGs stacked and cross-faded by the active phase; no canvas, no video, no
Lottie), and a specification card per phase with sub-numbered lines (1.1, 1.2 …).

**olamlabs.ai.** Restraint: a five-item nav, one thesis line, very little copy, one diagram carrying
the argument. The hero picture is drawn on a `<canvas class="lab-hero-forming">`: the image forms
from (and dissolves into) horizontal runs of colour, like scan lines, fading out toward the side where
the headline sits.

**Patterns we borrow (as patterns, not as artwork or words).**

- A scroll-linked sticky narrative: a numbered index that follows the reader, one picture that
  changes per step, one card per step.
- Numbered specification lines under each step as the proof (our codes: `1.1`, `2.3` …).
- Verb-led step names; one short paragraph per step; detail in the specification lines.
- An image that is made of data: a picture that dissolves into marks and resolves back.
- Typographic restraint and calm, slow motion; an FAQ that answers the hard questions plainly; the
  calls to action at the top and the bottom.

**What we do not copy.** Their artwork (Fin's isometric SVGs, Olam's scan-line pixels in full colour
and its domain ladder), their stage names, wording and "Specification" treatment as such, their
three-column proportions pixel for pixel, their fonts, their code. Our picture is our own: **the
brand's slanted speed bars as the data itself**, lime on Night (ink and dark limes on a pale-lime
panel on Paper), leaning at the logo's angle, with realistic photos of our fictional cast.

## 3. What Academorix AI really is (facts, with sources)

Full inventory produced from the code on 2026-11-14 (paths relative to the repository root).

**Engine** (`services/platform/ai`, `services/academorix/assistant`, ADR 0007)

- Reads through the owning services, as the caller, with a field allow-list
  (`services/academorix/assistant/src/modules/assistant/functions/context.function.ts:13-30`); athlete facts sent: first name, age, team, age
  group, sport, squad role, shirt number, sport attributes, attendance (`context.ts:93-135`).
- Three layers that only narrow: academy ceiling → the person's grants → the person's own choice; no
  "act without asking" (`packages/academorix/domain/src/core/ai/ai-permissions.ts:5-16`); presets `read_only`,
  `ask_first` (default), `custom` (`:360-379`); never: pay, delete, send for you, change permissions
  (`AI_NEVER`, `:222-228`).
- Never read: safeguarding, concern, medical, injury, incident, clearance
  (`packages/academorix/domain/src/core/assistant/assistant.ts:5-14`); message text (`capabilities.ts:71-80`); never
  copied: contact details, exact date of birth, register notes, documents, consents (`context.ts:20-24`).
- Consent: a child's data only with that child's AI consent, read on every call, no decision = no
  (`ai-consent.ts:14-31`); athletes under 18 do not use AI (`minors-rule.ts:6-9`); staff whose only
  roles are medical or DSL get no AI (`role-rule.ts:10-17`).
- Redaction on every part sent: emails → `[email]`, IBANs → `[iban]`, 9+ digit runs → `[number]`
  (`services/platform/ai/src/modules/ai/functions/redact.function.ts:9-36`); first names are sent by design.
- One gate: platform switch `ai.engine`, academy switch `ai.enabled` (after the AI notice is accepted),
  a switch per capability (`ai.capabilities.off`); 20 requests a minute per person, 600 an hour per
  academy (`services/platform/ai/src/modules/ai/actions/api.action.ts:268-269`); at most 6 steps and 60,000 tokens per question
  (flags; `agent/turn.ts:68`); 2,000 output tokens per call (`api.ts:643`).
- Model routing: the Claude API (`claude-sonnet-5-5`) in the US (`inference-geo.ts`); short tasks such
  as conversation titles on the small model (`routing.ts`, `ai.routing.smallModel`); prompt caching on
  the stable prefix (`ai.promptCaching`); both switched on at launch (`AI-LAUNCH-SWITCH-ON.md` step 2).
- Checks before a draft is shown: health or safeguarding words the model introduced, ratings against
  the sport's attributes and scale, the language; a failure is regenerated once, then held with no
  text kept (`services/academorix/assistant/src/modules/capabilities/functions/checks.function.ts:1-10,98-109`).
- Audit: an `ai_usage` row and an `ai.generated` event with ids and counts, never text (`api.ts:691`);
  the family access-log line "Academorix AI drafted from <source> for <member>" (`ai-access-log.ts`).
- Retention: drafts 90 days (`drafts.ts:20-23`), saved conversations 90 days, usage rows 13 months then
  without the person (`services/platform/ai/src/modules/ai/actions/retention.action.ts:14-20`).

**Sidekick, the assistant**: one-tap drafts (`capabilities.ts:112-211`: coach brief, player summary,
session notes, assessment wording, athlete progress and drills for 18+, family week, billing explainer,
onboarding), questions about the record on screen, the tool agent with a question picker and answer
blocks whose figures come from records (flags `ai.agent`; plan `ai-assistant-phases-2026-11-11.md`
200-227), approval cards built by the server for actions, single use, 15 minutes, the model can never
approve (`ai.agent.writeTools`; plan 181-196), saved conversations (`ai.threads`), persona tools that
point at what needs a person: missed-session counts, invoices due, sessions waiting for a reply
(`ai.personas.*`).

**Agents**: the tool agent's closed tool list (`agent/tools/names.ts:2-38`), scheduled workflows: the
coach brief daily at 04:00 UTC (08:00 in the UAE) and the family weekly summary on Sundays at 15:00 UTC
(`jobs.ts:37-45`), opt-in, run as the member with read-only access, the push says only "ready"
(`workflows/rules.ts:1-14`); term report drafts for each coach, never sent to families by the system;
`assistant.tool_executed` audit with ids only.

**Vision** (`services/vision/video-analysis`, ADR 0041/0045): players and ball detected and tracked,
identity from shirt numbers plus the coach's confirmation, events (sprint, pass, shot, possession,
press), metrics with a confidence; families see only their own child's coach-approved numbers at 0.7
or above; opponents anonymous; only video-consented athletes identified; no faces, no face recognition,
no crops or frames stored, no frames sent to a language model; raw video purged after 30 days;
stored in Doha (GCP `me-central1`) and analysed either on the CPU job in Doha or on GPU servers in the
EU (`europe-west4`; a US fallback is off by default), always disclosed in the app ("Analysed on secure
servers in the EU"); only a temporary copy leaves Doha and it is deleted when the job ends (ADR 0073 and
its EU GPU addendum). Highlights: everyone except kept, consented
players blurred, a clip that would show anyone else is refused, no audio, a coach approves each reel.
Wearables (Footbar, football): a fixed rule (`suggestAttributeDeltas`) turns measured data into
suggested player-card changes; approving only pre-fills the coach's assessment
(`services/academorix/development/README.md:107-127`).

**Controls**: Sidekick credits a month from the price book (`AI_TOKEN_CREDITS_PER_MONTH`: Starter
500, Pro 1,000, Business 2,000, Enterprise 6,000; trial 300) and Video Analytics hours (2 / 4 / 8 / 24);
alerts at 80% and 100% in the app and by email; an academy cap and a cap per member; the academy's
feature switches (`ai.academy.features`); per-member presets.

**Launch status (owner, 2026-11-14: "all ai will launch day 1").** The page shows no "Coming" chips:
every feature above is switched on at launch by the runbook (`.claude/worktrees/AI-LAUNCH-SWITCH-ON.md`).
Not claimed: web search (stays off at launch), Bedrock (only if the owner chooses it; today's notice
names Anthropic in the US), zero data retention (declined by Anthropic on 30 Nov 2026: Claude API
calls run under Anthropic's standard API retention; Amazon Bedrock, where the model maker does not
receive inputs or outputs, is the platform default and the only route for athlete data unless the
academy chooses the Claude API, ACA-2892), any "autonomy" that acts
without a press (it does not exist). Two items the brief asked for are not in the code yet and are
registered: **@ mentions in the composer** and a **"needs attention" summary as its own block**
(described through the persona tools that exist) — `ISSUE-REGISTER.md` AI-J1, AI-J2.

## 4. The proposal: one evening, followed through Academorix AI

**The moment.** Tuesday, 18:40: the under-12s finish training. Coach Omar takes the register and asks
Sidekick to draft the session notes. We follow that one request, then the next morning, then the match
video on Saturday, then the academy's controls and the guarantees.

**The visual thread: the Field.** One canvas of a few hundred slanted speed bars (the mark's three bar
lengths, leaning at the logo's 10°). They are the data. In the hero, the session photo dissolves into
them on the reading-start side; in the engine they arrive in lanes, are narrowed by the asker's
permissions, lose what is removed, pass one gate and three checks, and assemble into a draft card; in
the Assistant they frame the morning panel and run into the prepared action; in Agents they run down a
step spine to a press; in Vision they resolve back into a video frame and draw the players' tracks; in
Controls they fill the credit meter; in Safety they settle into the UAE store, trace the one exception
out and back, and finally draw the retention chart. Lime on Night in dark; ink and dark limes on the
pale-lime illustration panel on Paper (the illustration grammar of `apps/academorix/docs/src/internal/standards/ui.md`).

**Layout.** Desktop (≥ 1100px): a sticky chapter rail on the start side (chapter, local time, the
steps of the open chapter), the sticky square stage in the middle, step cards scrolling on the end
side (title, paragraph, numbered specification lines). Phone and tablet: the stage is sticky at the top
(a square of at most 42% of the screen height) and the cards scroll under it; a compact chapter strip
replaces the rail. Every step's words are real text; the stage is decorative (`aria-hidden`) and every
picture has its words in the step card.

**Sections.**

| # | Section | Anchor | What the stage shows | Steps |
| --- | --- | --- | --- | --- |
| 0 | Hero: "From the final whistle to the morning brief" | — | session photo dissolving into bars | — |
| 1 | The data engine (18:45) | `how-it-works` | lanes → asker's window → removed tray → gate → checks → draft card | 6 |
| 2 | Sidekick (08:00, the next morning) | `assistant` | the morning panel: brief, what needs you, prepared action, answer blocks | 4 |
| 3 | Agents (overnight and on schedule) | `agents` | step spine, the schedule, the press, the audit line | 3 |
| 4 | Vision (Saturday's match) | `vision` | frame resolved from bars, detection boxes, tracks, blurred clip, card suggestion | 4 |
| 5 | Your academy's controls | `controls` | credits meter by plan, switches, presets and the access log | 3 |
| 6 | Safety and privacy | `safety` | UAE store, the one exception, never-read rows, retention chart | 3 |
| 7 | Questions, then Book a demo / Start free trial | `faq` | — | — |

**Motion per section.** The hero photo forms from bars once on load (about 1.2 s), then drifts very
slowly while in view. Between steps the bars move to their new places with a staggered ease (~0.9 s,
the brand's `ease-burst`); streaming formations (lanes, the gate) flow continuously at a calm speed
while the stage is on screen. No loops on AI controls, no pulsing, no glow. The rail's progress bar is
a CSS scroll-driven animation where supported. **Reduced motion**: no tweening, no drift; every step
draws its final picture at once; the hero is a still photo with a still band of bars. Without
JavaScript every word is on the page and the stage shows the first picture.

**Copy outline.** Plain, specific, sentence case, no hype words, no em dashes, no exclamation marks;
English first, then Arabic (Modern Standard, written first-hand) and Russian through the area's
dictionaries. Numbers from code: credits and video hours from `@academorix/domain`; nothing typed by
hand. Data residency in the site's words (DPA v1.0, ACA-2108): personal data is hosted on Google Cloud in
Doha, Qatar, with a planned move to AWS in the UAE; AI processing in the EU or US is the one exception.

**Content model.** Two new section types in the "ai" area: `aiJourneyHero` (eyebrow, title + mark,
lede, chips, two actions, a library photo, the moment caption) and `aiJourney` (rail labels and
`chapters[]` with anchor, number, time, eyebrow, title + mark, lede and `steps[]` of label, title,
body, `scene` key and `specs[]` of code + text). The FAQ and the closing band reuse the generic `faq`
(with FAQ JSON-LD) and `cta` sections. The page document `page-ai` is replaced in
`docs/land/ai.ts`; the Studio mirror lists the same fields and the scene keys.

**Tech.** No new dependency. Canvas 2D for the Field (one module, `field.ts`, framework-free), DOM
for every scene's interface pieces (scaled with container query units so they keep their proportions
from 320 px to 640 px), CSS transitions for the scene layers, the scroll position (a passive scroll
listener) for the active step, `history.replaceState` to keep the current chapter in the URL (so a language switch can keep it).
The canvas starts the first time its stage is in view (the landing's one in-view rule, `useDemoInView`
in `src/components/land/kit/in-view.ts`, ACA-2385: 25 % of it or 200 px, then on an idle moment), pauses
when no part of it is on screen and in hidden tabs, caps the pixel ratio at 2 and never runs a frame
loop under reduced motion. No component on the page makes its own observer, visibility listener or
reduced-motion query. The hero photo is a `next/image` with `priority`
(the LCP element); the canvas only paints on top of it.

**Checks planned.** `typecheck`, `lint` (RTL, cursors, illustrations), `test`, `build`, `build:cf` +
`smoke:cf`, the seed check and `land-i18n.mjs`; Lighthouse (mobile ≥ 90) and axe on `/ai`; Playwright:
the journey scrolls through every chapter, reduced motion shows the still version, Arabic mirrors, a
language switch keeps the chapter.

## 5. Revision after the owner's first look (14 Nov, evening)

The owner saw the first build (sections 4 above) and asked for: a much shorter page ("make it as
cases"), a bigger picture with less white space, motion inside the pictures (locks, indicators,
switches), sport-related shapes "like the matrix", and a hero that rotates through sports with a
progress bar. What changed:

- **Hero: a sport carousel** (`hero-carousel.tsx`, `hero-field.tsx`). Six sports, each with its
  athlete's drawn 3D character (ACA-2814: never a realistic photo of a child): football (char-zayd),
  swimming (char-lina), karate (char-hana), volleyball (char-layla), athletics (char-idris),
  gymnastics (char-maya). A sport without a character of its own gets a slide when one
  exists (at most six, apps/academorix/docs/src/internal/standards/ui.md 5g.11 Carousels). Each slide pairs the photo with one real AI
  output for that sport (session notes, a family's weekly summary, assessment wording the coach
  decides on, a coach brief, a player summary) on a card. React Aria tabs name the sports (arrow
  keys), carry a progress bar (a CSS animation whose end moves on, 6 s), pause on keyboard focus, a
  mouse resting over it (ui.md 5g.11, follow-up 49), off screen, a hidden tab or the Pause button; reduced motion shows the first sport with manual tabs.
  The in-view rule is the kit's (`useDemoInView`, ACA-2385): it starts at 25 % of the hero or 200 px, a
  return starts a new round (the current sport's wait and scan start again), and the scan never plays
  before the hero was in view.
  The bars re-form from each new photo. The h1 stays the same on every slide. Only the slide shown
  and the next are loaded; the first is the largest paint.
- **The journey becomes "Academorix AI at work": six cases** (`case-player.tsx`): the data engine,
  Sidekick, agents, vision, your controls, safety and privacy, as tabs over one 680 px stage with the
  case's steps beside it. Steps play one after another with a progress bar (6.5 s, the first 8.5 s),
  then the next case; same pause rules; a step or case can be chosen at any time. Every case's words
  are in the page (inactive panels mounted, inert and hidden). `/ai#vision` and the older anchors
  open their case. The page is now about a third of the first build's length.
- **Shapes** (`shapes.ts`): when a case starts, the bars swarm in from everywhere (data from many
  places) and lock into a brand illustration drawn from `@academorix/brand/illustrations`
  (sport-football, ai-sidekick, perf-speed, perf-video, ai-credits, security), then become the case's
  picture. No new artwork: the brand's own illustration set, on its lean, in its tones.
- **Motion inside the pictures** (ai.css, "motion inside the pictures"): locks close and take the
  mark's colour, the gate's switches light one by one, checks tick as the stream passes, the agent's
  steps tick, the draft types itself line by line, the attendance bars grow, Approve and Send are
  pressed and turn into "Approved" / "Sent", detection boxes follow the players, a playhead runs the
  match timeline, switches flip, the access log fills in. Each plays once when its piece appears,
  after the shape intro; reduced motion shows the final state with no motion.
- **Interaction states** follow the 14 Nov rule: tabs, steps and Pause are React Aria components with
  hover (pointer only), pressed (0.97), focus ring, selected (tint and mark, never like hover);
  140 ms colour and background transitions only.

## 6. Second revision: one full-screen scroll (15 Nov)

The owner preferred a scrolling experience to the cases player and asked for it full screen and
cinematic. What changed (`scroll-journey.tsx`, `field.ts` `scrub()`):

- **One pinned, full-height stage** driven by the page's scroll. The bars sit between two pictures
  (`Field.scrub(from, to, t)`), so scrolling back plays it backwards. Each keyframe holds for half
  its scroll and moves to the next in the other half, with a sweep from the reading-start side.
- **The story's keyframes:** data swarming in (the section's words) → per chapter, the brand
  illustration (chapter words) → each step's picture (step words) → in the vision chapter the match
  frame forms out of the bars before the photo and its tracking boxes appear.
- **Cinema:** the band is dark in both themes; the site header follows the site's headroom rule over
  the pin (hides on scroll down, returns on any scroll up: `html[data-head]`, the top stack in `shell/top-stack.tsx`, nothing
  of its own on this page); the stage grows with the screen (up to 1120 px); a lime glow under the brightest bars
  where the canvas supports filters; an AI scan sweeps the picture on each change.
- **Words and addresses:** every block (section, 6 chapters, 23 steps) is in the page in order
  (h2 → h3 → h4), only the current one visible; chapter anchors sit where each chapter starts in the
  scroll (`/ai#vision`), older anchors still land; a rail of six chapter links shows scroll progress.
- **Reduced motion:** pictures change at once at each step, no streams, no fades, no scan.
- The cases player (`case-player.tsx`, `stage.tsx`) is removed; the hero carousel stays.
- **The map (owner, 15 Nov):** step 6.1 ("Where data lives") draws a dot map of the world from the
  bars: land from Natural Earth 1:110m (public domain) on a 7.5° grid (`WORLD` in `formations.ts`),
  no borders. Doha, Qatar is lit lime with a pin to "Hosted in Doha, Qatar"; two streams run to the EU and
  the US (requests out, drafts back). It is the only map on the page, it shows no cities, sites,
  academies or people, and it says no more than the residency sentence. Geography does not mirror:
  in Arabic the canvas map is drawn pre-mirrored (`FormationInput.mirror`) and its labels sit at
  physical positions (`rtl-physical`).

## 7. Restored on the final shell (16 Nov)

The canvas batch (`80ba2bea9`) had replaced the journey with a static page; this restores it on the
new shell and kit. What changed from section 6:

- **Page:** `aiJourneyHero` (the sport carousel) and `aiJourney` replace the static `aiHero` and
  `aiPhases`; after them the board's own sections stay (what comes out, for coaches, for the office,
  credits, consent and data use, questions, previous / next, the closing band). The chapter anchors are
  `how-it-works`, `sidekick` (the product bar's topic; `#assistant` still lands there), `agents`,
  `vision`, `controls`, `safety`; the board's `safety-and-privacy`, `credits` and the others stay.
- **Grounds (PAGE-TYPES 18):** the hero sits on the page's ground (it was painted `--background` before
  too, the static page made it a Night hero), so the product bar at rest over it is the page's ground, not
  a pale film over Night (the grey band: the bar paints the page background at 85% and the static hero
  was `dark`). The journey is the page's one inverse stage: a `.ld-band.dark` in `#main`, so land.css 0d
  makes it a Night panel (24 px around, 24 px corners) on a light page and the Night ground itself in dark.
- **Product bar:** the header is sticky like on every page (headroom) and the product bar rides with it,
  so there is no cinema rule of its own; the pin sticks under the stuck bar (`top: var(--lk-pbar-h)`), the scroll position
  is measured from the pin's sticky offset, and an address lands where the pin starts.
- **Reduced motion** reads as a static article (same rules as a short screen), the hero keeps manual tabs.
- **Map:** the dot map of step 6.1 is drawn on a canvas, not an inline `<svg>`, so the illustration guard
  needs no allowlist entry.

# 0069 — Landing product frames are generated live HTML

- Status: Proposed. Renumbered on 2026-11-18 from 0052 (a duplicate of the path A ADR 0052, shared platform packages stay local) by owner decision; the landing set is now 0067 to 0070.
- Date: 2026-11-16
- Deciders: the owner (15 Nov 2026, relayed in `PAGE-TYPES.md` section 7: "frames are real components (HTML), never a picture of a screen"; frame rules of 15 Nov night, section 21); Claude (design)
- Builds on: ADR 0067; `apps/academorix/docs/src/internal/standards/ui.md` section 5e "Frames: how a screen is presented", section 4 "Tokens only"
- Related: `apps/web/components/land/README.md` ("Frames", "From a board to code")

## Context

The landing shows the product in frames: console and Ops screens in a browser or window frame, the app in a phone,
the station in a tablet. The design canvas (outside the repo) draws every one of those screens as live markup with
its own console stylesheet. Three ways to put them on the site were possible: a picture of each screen, a React
redraw of each screen, or the canvas's own markup. The owner asked that frames are real HTML (sharp at any zoom,
themed light and dark, able to move) and that nothing be "ported by hand": a board's screen uses hundreds of
canvas-only classes, and the README says never to port that markup.

## Decision

A product screen on the landing is the canvas's markup, captured and committed as repo-owned source, and rendered
inert.

- **Capture.** `scripts/land-shot.mjs grab <Board> <index> <area>/<name>` records the board and the element in
  `scripts/land-shots-src/manifest.jsonl` (and a WebP picture under `public/shots/<area>/<name>.webp`).
  `scripts/land-live.mjs build` re-opens every board of the manifest and writes one module per screen
  (`lib/marketing/live-shots/generated/<area>/<name>.ts`: markup, size, theme, direction), the lazy index
  (`lib/marketing/live-shots/index.ts`), the union of the canvas rules scoped to `.axl`
  (`styles/land/live-shots.css`) and the pictures the screens show (`public/shots/_blob`). Everything it writes is
  generated: never edited by hand.
- **Isolation.** The board's root becomes `.axl`; only rules that match the frame are kept; hover, focus and press
  rules are dropped; viewport queries are decided at the board's width; keyframes are renamed `axl-<name>`; headings
  become `div`s so a frame never adds to the page outline; scripts, handlers and editable attributes are removed. The
  stylesheet is unlayered so that it wins over Tailwind and HeroUI classes of the same name.
- **Rendering.** `components/land/kit/live-shot.tsx` (`LiveShot`) puts the markup in a box that reserves the aspect
  ratio and scales it by container width in CSS (no client JavaScript, no layout shift), through
  `dangerouslySetInnerHTML`, `aria-hidden` and `inert`. A caller's `alt` gives the box `role="img"`. Anchors are turned
  into `<span data-a>` (`live-shot-html.ts`, `scripts/live-shot-anchors.test.mjs`) so a frame can sit inside a card that
  is itself a link without nested anchors (React hydration error 418). `Shot` uses the live screen for a shipped
  picture; an image uploaded in Sanity always wins; the WebP is the fallback.
- **Invariants.** A frame is never interactive and never read by assistive technology (the page's text says what it
  shows); it contains no personal data, only the fictional cast; its colour literals are the canvas's own values
  (250 `oklch()` and 22 hex in `live-shots.css`) and are exempt from "tokens only", listed as artwork in ADR 0067;
  `check-illustrations` skips folders named `generated`, so the inline `<svg>` drawings in the markup (in 519 of the 602 modules) are not flagged.
- **Regeneration** needs the design canvas on the machine (`LAND_CANVAS`, default
  `~/Projects/figentra/academorix-landing-design/canvas-v21-4/project`, and `LAND_BLOBS`) and Playwright; it runs from
  the repository root and is never run against a temporary copy of the canvas (a board that no longer exists cannot be
  rebuilt). CI does not regenerate frames; it checks the committed output (anchors test, lint, typecheck).

## Consequences

- Frames are sharp, themed and can move (`data-live` loops target `[data-live] .axl .<board-class>`), with no
  PNG weight and no per-theme screenshots.
- The repo carries 602 generated modules (about 4 MB of TypeScript-wrapped HTML) and a 362 KB stylesheet that every
  route imports (ADR 0067 budget goal). A page loads only the modules it uses.
- The frames are not console components: when the console's look changes, frames change only when the board is
  redrawn and recaptured. Owner of regeneration: the landing build lane with the design lane's canvas; the canvas
  location should be archived somewhere durable (it is a folder on one machine today).
- Frames show the board's English text. Translating them is a later dictionary job (ADR 0068); `PAGE-TYPES.md`
  section 25 expects Arabic frames in Arabic.
- Review should treat `generated/**` as output: review the generator and the manifest, not the markup.

## Alternatives considered

- **Pictures (WebP) of each screen.** Blurry when zoomed, one file per theme and language, cannot move; kept only as
  the fallback.
- **Redrawn in React from console components.** Would follow the console, but needs hundreds of screens rebuilt and
  kept in step with fixtures; the design lane draws boards, not components. Rejected for launch; revisit if the console
  exposes a read-only preview of its screens.
- **Iframes of the console with demo data.** Needs a backend or fixtures at request time, ships the console bundle and
  breaks the "inert, no personal data" invariant. Rejected.

## Update 17 Nov 2026

What changed on the second branch. Facts only; the decision above stands and the status line is unchanged. No frame was recaptured.

- **The enter runtime reads frames, never edits them.** `LiveShot` marks the box that holds a generated screen with `data-ld-frame`; about 900 px before it is in view the runtime (`components/land/kit/enter-client.ts`) reads the screen once and marks parts (KPI numbers count up, bars and fills grow, chart lines draw, rows and chips come in with a stagger). The generated markup under `live-shots/generated` is untouched, and the screen's static chrome stays still. A frame's `figure` and its window, phone or stage enter as a block.
- **Shadow-safe frames.** The clipping boxes around frames and hero scenes clip open by `--ld-shadow-safe` (80 px) so a framed element's shadow is never cut. `scripts/shadow-sweep.mjs` does not sweep inside generated `.axl` screens.
- **Kanban is not a frame.** The enrolment boards now use the kit's `KanbanBoard` (ADR 0067 update); a module's `shot` stays the fallback.
- **Recapture is pending.** The design lane's changed-boards list for 17 Nov (landing canvas v62, add-on canvas v16) is in `.claude/worktrees/LANDING-CHANGED-BOARDS-2026-11-17.md`; the frames were not recaptured, and the pages for Community, Desk and Video have no frames yet. Frames still show the board's English text.

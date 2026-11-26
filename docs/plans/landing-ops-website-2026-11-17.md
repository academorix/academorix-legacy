# Ops Website screens: tidy (F6), 17 Nov 2026

Scope: `apps/operator/src/screens/website/**`, `apps/operator/src/lib/website/**`, `apps/operator/AGENTS.md`.
Source: `docs/plans/landing-triage-2026-11-17.md` section 2, F6 (T11 to T15). No permission, RBAC, money or service change.

## Done

| Item | Finding | Change |
| --- | --- | --- |
| T11 new-tab names | Most anchors already had the spoken words; the Pages row menu "Open in editor" (a `window.open`) had none, and three inline anchors repeated the markup. | One `ExternalLink` (`content-parts.tsx`; button, link or icon look) with `rel="noopener noreferrer"`, the arrow and "(opens in a new tab)". Overview, page detail and the row menu use or carry it. `NewTabNote` and `useNewTabLabel` removed. |
| T12 soft strips | The triage count (13) was stale. Real notice strips: only `FailedCheckBlock`. The other `-soft` uses are chips, diff lines (before and after) and one code mark for a redirect loop. `bg-white` on the preview iframe was already `bg-background`. | `FailedCheckBlock` is a HeroUI `Alert` (danger or warning, `role` alert or status). Diff lines, chips and the loop code mark stay. |
| T13 toast versus inline | `WriteError` already raises one danger toast per failure and shows the reason in place; `toastDone` toasts a success. | Written down as rule 10 in `apps/operator/AGENTS.md`. |
| T15 AGENTS rows | Rule 3 (direct `/website/operator/*` calls) and the Website PII row were already present (commit `470ccdcc0`). | Verified, no change. |
| Tidy | Unused imports `fromDubaiInput`, `cleanTargets` and type `W`. | Removed. |
| Guard test | Nothing held the rules. | `lib/website/screen-rules.test.ts`: only `ExternalLink` opens a tab, the editor menu item names the new tab, `FailedCheckBlock` has no `-soft` tint. 5 pass. |

Checks: operator typecheck clean; the new test file run alone (5 pass); oxlint shows no new warnings; oxfmt run.

## Review follow-ups

- Failed-check list: it sits directly in `Alert.Content` with the title (not in the muted `Alert.Description`), so it keeps the foreground colour.
- `screen-rules.test.ts` parses the screens with `typescript` (every quoting of `target`, `window.open`, any raw `<a` outside `ExternalLink`, a soft-tinted notice box, a soft tint in any failed-check function) and has negative fixtures.
- `safeHref` and the links out. `ExternalLink` runs every address through `safeHref` (moved to `lib/website/links.ts`, re-exported from `content-parts.tsx`; same pattern as before). The overview link already went through it. The live link and "open live" in the preview pane were not filtered at the anchor before, but their address is built from `previewOrigin` only after `isSafeOrigin` (the same pattern), so nothing that opened before is refused now. `safeHref` accepts `https://` anywhere and `http://localhost`; it refuses a relative path (`/x`, `//host`; it never accepted one, the links out are absolute addresses), `javascript:`, `data:`, `blob:`, `file:`, `http://` on any other host (also `http://localhost.example.test`) and a missing value. `lib/website/links.test.ts` pins this (https and localhost pass; the rest give `null`).

## Left

- T14 (use the shared `Loading`, `LoadError`, `Empty`, `ReasonDialog` instead of `FrameEmpty`, `FrameError`, `ActionDialog`): not done, on purpose. The shared ones live in `apps/operator/src/ui.tsx` (other lanes' file), speak only the `ops.*` catalogue (en, ar, ru) and cannot say a title with a sentence, what did not load, the server's line, a Health link, an optional or absent reason or a step-up note. Moving 13 screens onto them means either widening the shared components or moving the Website words into the shared catalogues (the same job as review BLOCK 2, triage X21). Rule 10 in AGENTS.md records the reason and forbids a third set. Needs the owner or the Ops lane to choose.
- `site-languages.test.ts` (the 15-language chain with `apps/web/lib/i18n/locale.ts` and `services/platform/website/locales.ts`) could not be run: it imports `@academorix/api`, whose `dist` is not built on this box, and the build did not finish in time. Unverified; I did not touch `site-languages.ts`.
- Remaining oxlint warnings in the Website screens (nested components in `prices.tsx`, `pages.tsx`, `page-detail.tsx`; `validation` unused in `SubmitDialog`; iframe sandbox with scripts and same origin for the preview) were there before; the sandbox one is a security-adjacent choice and is left for the lane that owns the preview.
- Words and Templates are still the two stubs (`words.tsx`, `templates.tsx`): they belong to the sites lane (boards OpsWordCatalogue, OpsStarterTemplates); nothing done here.
- States (loading, empty, error with retry, saving, conflict, disabled): a count by screen shows each screen has loading, an error frame and an empty frame; a conflict (`aborted`) reads "reload" through `WriteError`. Whether each reads right in a browser is unverified: no browser was run (no mock backend session within the time).

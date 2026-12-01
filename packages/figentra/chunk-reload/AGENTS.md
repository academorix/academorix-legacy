# @academorix/chunk-reload — agent rules

One guarded reload for a tab that was open across a deploy (ACA-2866). Every deployed web app uses it:
the Next apps (web, docs, sites) through `./react`, the Vite apps (console, ops, Oversight) through
`installViteChunkReload()` in their `main.tsx`.

- Framework- and product-neutral: no router, no `@academorix/*` import, no product words, **no UI**. The
  page the visitor sees after a second failure is the app's own error page; this package never draws one.
- **Never loops.** The flag (`chunk-reload.done` in `sessionStorage`) is written before the reload
  and kept for the tab's session. A failure that finds it set does not reload. A browser that blocks
  storage, throws on it, or does not keep what was written never reloads (it could not remember it did).
  Offline never reloads either (the reload would only show the browser's own error page).
- One reload per page load at most, however many chunks fail in the same tick (`createChunkReload` keeps
  that state), and the Vite listener cancels `vite:preloadError` only when a reload is under way, so a
  failure that is not retried reaches the route's error page as before.
- The page is not read at import: everything that touches `window` is behind a function call, so a server
  render of an app that imports this package is safe.

## Parts

| Part | File |
| --- | --- |
| Failure classifier, once-per-session flag, Vite and Next listeners | `src/index.ts` |
| `ChunkReloadGuard` (Next layouts), `useChunkReloadOnError` (every Next `error.tsx` / `global-error.tsx`, including nested ones), `ChunkReloadBoundary` (Next apps with no `error.tsx`: wraps the page in the root layout, throws every other error again) | `src/react.tsx` |
| `boundaryView`, the boundary's decision as a pure function | `src/index.ts` |

## PII

None. The flag is the constant `1` in the tab's own `sessionStorage`; nothing is sent or logged.

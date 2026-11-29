/*
 * Ops > Website: which addresses a screen may open or frame (pure, no React).
 */

/**
 * An address from the server (the editor, the live site, the preview) when it is safe to open in a
 * new tab: `https://` anywhere, or `http://localhost` (local work). Everything else gives `null`:
 * a relative path, `http://` on any other host (including `http://localhost.example.test`),
 * `javascript:`, `data:`, `blob:`, `file:` and a missing value. Matches `isSafeOrigin` in
 * `page-detail.ts`, which gates the preview frame.
 */
export const safeHref = (url: string | null | undefined): string | null =>
  url && /^https:\/\/|^http:\/\/localhost[:/]/.test(url) ? url : null;

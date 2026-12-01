// The brand drawing of the edge's own pages (apps/academorix/help/src/internal/standards/ui.md, "Full-page states always carry a
// brand illustration"): the `error` drawing of @academorix/brand/illustrations, the nearest one for a
// page or link that is not there (the standard's table), painted with the set's `--illustration-*`
// variables, left to right and mirrored, plus the set's light and dark colours.
//
// COPY of the `error` entry and the tokens of apps/sites/renderer/src/content/outage/art.json (written by
// apps/sites/renderer/scripts/gen-state-art.mjs from the brand set); do not edit by hand. The edge app has no
// dependency on the brand package (a Worker with no build step beyond wrangler), so src/edge-pages.test.ts
// fails when this file is not the sites file's current copy.

export const STATE_TOKENS: Readonly<Record<"light" | "dark", Readonly<Record<string, string>>>> = {
  light: {
    panel: "#ebffd5",
    primary: "#080906",
    "shade-1": "#1b3f0b",
    "shade-2": "#3a7411",
    backdrop: "#d5ffa7",
    cutout: "#ebffd5",
  },
  dark: {
    panel: "#141c0c",
    primary: "#b5ff56",
    "shade-1": "#8fbf3f",
    "shade-2": "#6e9432",
    backdrop: "#24361a",
    cutout: "#10180a",
  },
};

export const STATE_ERROR_ART: Readonly<Record<"ltr" | "rtl", string>> = {
  ltr: '<svg viewBox="0 0 280 240" aria-hidden="true"><g transform="translate(21.16 0) skewX(-10)"><rect x="32" y="20" width="16" height="40" fill="var(--illustration-backdrop)"/><rect x="220" y="20" width="16" height="60" fill="var(--illustration-backdrop)"/><rect x="230" y="150" width="16" height="60" fill="var(--illustration-backdrop)"/><rect x="40" y="182" width="16" height="40" fill="var(--illustration-backdrop)"/><rect x="28" y="90" width="40" height="14" fill="var(--illustration-shade-2)"/><rect x="12" y="118" width="56" height="14" fill="var(--illustration-shade-1)"/><rect x="36" y="146" width="32" height="14" fill="var(--illustration-shade-2)"/><path d="M142 50L206 198H78Z" fill="var(--illustration-primary)"/><path d="M142 106V154" fill="none" stroke="var(--illustration-cutout)" stroke-width="16" stroke-linejoin="miter" stroke-linecap="butt"/><rect x="134" y="166" width="16" height="16" fill="var(--illustration-cutout)"/></g></svg>',
  rtl: '<svg viewBox="0 0 280 240" aria-hidden="true"><g transform="translate(280 0) scale(-1 1)"><g transform="translate(21.16 0) skewX(-10)"><rect x="32" y="20" width="16" height="40" fill="var(--illustration-backdrop)"/><rect x="220" y="20" width="16" height="60" fill="var(--illustration-backdrop)"/><rect x="230" y="150" width="16" height="60" fill="var(--illustration-backdrop)"/><rect x="40" y="182" width="16" height="40" fill="var(--illustration-backdrop)"/><rect x="28" y="90" width="40" height="14" fill="var(--illustration-shade-2)"/><rect x="12" y="118" width="56" height="14" fill="var(--illustration-shade-1)"/><rect x="36" y="146" width="32" height="14" fill="var(--illustration-shade-2)"/><path d="M142 50L206 198H78Z" fill="var(--illustration-primary)"/><path d="M142 106V154" fill="none" stroke="var(--illustration-cutout)" stroke-width="16" stroke-linejoin="miter" stroke-linecap="butt"/><rect x="134" y="166" width="16" height="16" fill="var(--illustration-cutout)"/></g></g></svg>',
};

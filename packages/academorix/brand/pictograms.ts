/**
 * Academorix pictogram system v2 + spot illustrations, extracted verbatim from the
 * Academorix Brand System page (basalt-brand/apps/academorix/brand/brand-system.html,
 * section "Iconography · pictogram system v2 + illustration"). Do not redraw.
 *
 * Grammar: 24px canvas, 20px live area, square caps, miter joins, stroke steps with size —
 * 16px→2.25, 20px→2.4, 24px→2, 32px→1.875 (stroke-width in the 24 viewBox). Use
 * `strokeForSize(size)`. Icons are stroke-only in currentColor unless a shape sets its own fill.
 */
export type PictogramShape = {
  tag: "path" | "circle" | "ellipse" | "rect" | "line" | "polyline" | "polygon";
} & Record<string, string>;

export const PICTOGRAMS = {
  symbol: [
    {
      tag: "path",
      d: "M4 56 L26 8 H38 L16 56 Z",
    },
    {
      tag: "path",
      d: "M26 8 H38 L50 56 H38 Z",
    },
    {
      tag: "path",
      d: "M0 42 L3.21 35 H40 V42 Z",
    },
    {
      tag: "path",
      d: "M44 18 L46.75 12 H62 L59.25 18 Z",
    },
  ],
  "programme-aquatic": [
    {
      tag: "path",
      d: "M2 8l2.5-2 2.5 2 2.5-2 2.5 2 2.5-2 2.5 2 2.5-2 2.5 2M2 13l2.5-2 2.5 2 2.5-2 2.5 2 2.5-2 2.5 2 2.5-2 2.5 2M3 19h4M10 19h4M17 19h4",
    },
  ],
  "programme-academic": [
    {
      tag: "path",
      d: "M12 7v13M12 7C10 5.5 6.5 5 3 5v13c3.5 0 7 .5 9 2M12 7c2-1.5 5.5-2 9-2v13c-3.5 0-7 .5-9 2",
    },
  ],
  "programme-elite": [
    {
      tag: "path",
      d: "M5 3v18M5 4h14l-3.5 4.5L19 13H5",
    },
  ],
  "programme-team": [
    {
      tag: "circle",
      cx: "6",
      cy: "8",
      r: "2",
    },
    {
      tag: "circle",
      cx: "12",
      cy: "6",
      r: "2",
    },
    {
      tag: "circle",
      cx: "18",
      cy: "8",
      r: "2",
    },
    {
      tag: "path",
      d: "M3 20v-6h4M21 20v-6h-4M9 20v-8h6v8",
    },
  ],
  "programme-individual": [
    {
      tag: "circle",
      cx: "16",
      cy: "5",
      r: "2",
    },
    {
      tag: "path",
      d: "M15.2 9.5L13.8 16M15 10.5l3.2 2.1L20 10M15 10.5l-3.4 1.6L10 15M13.8 16l3.6 1.6-.8 3.4M13.8 16l-3.2 2.4-3.6-1",
    },
  ],
  "programme-combat": [
    {
      tag: "path",
      d: "M9 8H3v4h6M15 8h6v4h-6M9 6h6v8H9zM10 14l-3.5 7M14 14l3.5 7",
    },
  ],
  "programme-youth": [
    {
      tag: "circle",
      cx: "8",
      cy: "5",
      r: "2",
    },
    {
      tag: "path",
      d: "M6 21V10h4v11",
    },
    {
      tag: "circle",
      cx: "16.5",
      cy: "11.5",
      r: "1.8",
    },
    {
      tag: "path",
      d: "M14.5 21v-6h4v6",
    },
  ],
  "programme-community": [
    {
      tag: "circle",
      cx: "5.2",
      cy: "7.6",
      r: "2",
    },
    {
      tag: "circle",
      cx: "12",
      cy: "6",
      r: "2",
    },
    {
      tag: "circle",
      cx: "18.8",
      cy: "7.6",
      r: "2",
    },
    {
      tag: "path",
      d: "M3 21a9 9 0 0 1 18 0",
    },
  ],
  session: [
    {
      tag: "path",
      d: "M3 5h18v16H3zM3 10h18M8 3v4M16 3v4",
    },
  ],
  attendance: [
    {
      tag: "path",
      d: "M5 4h14v17H5zM9 4V2h6v2M9 13l2.5 2.5L16 10",
    },
  ],
  athlete: [
    {
      tag: "circle",
      cx: "12",
      cy: "6",
      r: "2.5",
    },
    {
      tag: "path",
      d: "M6 21v-4a6 6 0 0 1 12 0v4",
    },
  ],
  coach: [
    {
      tag: "circle",
      cx: "9",
      cy: "14",
      r: "5",
    },
    {
      tag: "path",
      d: "M9 9h11v5h-6",
    },
  ],
  guardian: [
    {
      tag: "circle",
      cx: "7.5",
      cy: "6",
      r: "2.5",
    },
    {
      tag: "path",
      d: "M3 21v-6h9v6",
    },
    {
      tag: "circle",
      cx: "18",
      cy: "12.5",
      r: "1.6",
    },
    {
      tag: "path",
      d: "M16 21v-4h4v4",
    },
  ],
  invoice: [
    {
      tag: "path",
      d: "M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6",
    },
  ],
  schedule: [
    {
      tag: "circle",
      cx: "12",
      cy: "12",
      r: "9",
    },
    {
      tag: "path",
      d: "M12 7v5l3 2",
    },
  ],
  venue: [
    {
      tag: "path",
      d: "M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12z",
    },
    {
      tag: "circle",
      cx: "12",
      cy: "9",
      r: "2.5",
    },
  ],
  report: [
    {
      tag: "path",
      d: "M4 20h16M7 20v-7M12 20V8M17 20v-4",
    },
  ],
  message: [
    {
      tag: "path",
      d: "M3 5h18v12H10l-4 4v-4H3z",
    },
  ],
  payment: [
    {
      tag: "path",
      d: "M2 6h20v13H2zM2 10h20M6 15h4",
    },
  ],
  next: [
    {
      tag: "path",
      d: "M5 12h13M13 7l5 5-5 5",
    },
  ],
  "sport-football": [
    {
      tag: "circle",
      cx: "12",
      cy: "12",
      r: "9",
    },
    {
      tag: "path",
      d: "M12 8.8l3 2.2-1.1 3.6h-3.8L9 11zM12 8.8V3.8M15 11l4.8-1.5M13.9 14.6l2.9 4M10.1 14.6l-2.9 4M9 11L4.2 9.5",
    },
  ],
  "sport-swimming": [
    {
      tag: "circle",
      cx: "18",
      cy: "7",
      r: "2",
    },
    {
      tag: "path",
      d: "M4 11.5l5-4.5 6 4.5M3 15.5l2-1.5 2 1.5 2-1.5 2 1.5 2-1.5 2 1.5 2-1.5 2 1.5M3 20l2-1.5 2 1.5 2-1.5 2 1.5 2-1.5 2 1.5 2-1.5 2 1.5",
    },
  ],
  "sport-basketball": [
    {
      tag: "circle",
      cx: "12",
      cy: "12",
      r: "9",
    },
    {
      tag: "path",
      d: "M12 3.8v16.4M3.8 12h16.4M5 6.3c2.5 3 2.5 8.4 0 11.4M19 6.3c-2.5 3-2.5 8.4 0 11.4",
    },
  ],
  "sport-martial-arts": [
    {
      tag: "path",
      d: "M9 8H3v4h6M15 8h6v4h-6M9 6h6v8H9zM10 14l-3.5 7M14 14l3.5 7",
    },
  ],
  "sport-tennis": [
    {
      tag: "ellipse",
      cx: "10",
      cy: "9.5",
      rx: "5.5",
      ry: "6.5",
    },
    {
      tag: "path",
      d: "M10 3v13M4.5 9.5h11M10 16.5V21",
    },
    {
      tag: "circle",
      cx: "18",
      cy: "18.5",
      r: "2.5",
    },
  ],
  "sport-gymnastics": [
    {
      tag: "circle",
      cx: "6.5",
      cy: "14",
      r: "3.5",
    },
    {
      tag: "circle",
      cx: "17.5",
      cy: "14",
      r: "3.5",
    },
    {
      tag: "path",
      d: "M6.5 3v7.5M17.5 3v7.5",
    },
  ],
  "sport-athletics": [
    {
      tag: "path",
      d: "M8 6h13v4H8zM10 10v11M19 10v11M8 21h4M17 21h4M3 13h2M3 17h2",
    },
  ],
  "sport-volleyball": [
    {
      tag: "circle",
      cx: "12",
      cy: "12",
      r: "9",
    },
    {
      tag: "path",
      d: "M12 12C12 8 10 5 6 3.8M12 12c3.5 1.5 4.5 4.5 4.5 7.8M12 12c-3.5 2-7 2-8.8 1",
    },
  ],
  "sport-handball": [
    {
      tag: "circle",
      cx: "8",
      cy: "8",
      r: "5",
    },
    {
      tag: "path",
      d: "M3 8h10M8 3c2 2.5 2 7.5 0 10",
    },
    {
      tag: "path",
      d: "M13 21v-9h8v9M13 16.5h8M17 12v9",
    },
  ],
  "sport-padel": [
    {
      tag: "circle",
      cx: "9.5",
      cy: "9.5",
      r: "6.5",
    },
    {
      tag: "circle",
      cx: "8",
      cy: "8",
      r: "0.5",
    },
    {
      tag: "circle",
      cx: "11",
      cy: "8",
      r: "0.5",
    },
    {
      tag: "circle",
      cx: "9.5",
      cy: "11.5",
      r: "0.5",
    },
    {
      tag: "path",
      d: "M14.2 14.2L19 19M17 21l4-4",
    },
    {
      tag: "circle",
      cx: "19",
      cy: "5",
      r: "2",
    },
  ],
  "sport-other": [
    {
      tag: "path",
      d: "M12 4l5 15H7zM9.3 12h5.4M4 19h16",
    },
  ],
  class: [
    {
      tag: "path",
      d: "M3 4h18v12H3zM8 16l-1.5 5M16 16l1.5 5M7 12l3-3 2.5 2 4-4",
    },
  ],
  exam: [
    {
      tag: "path",
      d: "M5 3h10l4 4v14H5zM15 3v4h4M8.5 14l2.5 2.5 4.5-5",
    },
  ],
} as const satisfies Record<string, readonly PictogramShape[]>;

export type PictogramName = keyof typeof PICTOGRAMS;

/**
 * The brand kit's remaining pictograms (assets/pictograms/{filled,ui,ui-additions}), kept
 * apart from `PICTOGRAMS` on purpose: they use `polyline`/`polygon` and per-shape `fill`,
 * which the native renderer (apps/mobile components/brand/pictogram.tsx) does not draw yet,
 * and `PICTOGRAMS` feeds the CMS pictogram list. Render them with a renderer that maps every
 * `PictogramShape.tag` (the web and console ones spread the attributes onto the element).
 */
export const UI_PICTOGRAMS = {
  // ── Filled variants (Brand System pictogram system v2): the solid flag/belt/session marks for small or selected states.
  "filled-combat": [
    {
      tag: "path",
      d: "M9 6h6v8H9z",
      fill: "currentColor",
    },
    {
      tag: "path",
      d: "M9 8H3v4h6M15 8h6v4h-6M10 14l-3.5 7M14 14l3.5 7",
    },
  ],
  "filled-elite": [
    {
      tag: "path",
      d: "M5 3v18",
    },
    {
      tag: "path",
      d: "M5 4h14l-3.5 4.5L19 13H5z",
      fill: "currentColor",
    },
  ],
  "filled-session": [
    {
      tag: "path",
      d: "M3 5h18v16H3z",
      fill: "currentColor",
    },
    {
      tag: "path",
      d: "M3 10h18M8 3v4M16 3v4",
      style: "stroke: var(--g, #fff)",
    },
    {
      tag: "path",
      d: "M8 3v4M16 3v4",
    },
  ],
  // ── Navigation and status pictograms (Brand System pictogram system v2): tab bar and ok/warn/bad/info status marks.
  "ui-bad": [
    {
      tag: "polyline",
      points: "6,6 18,18",
    },
    {
      tag: "polyline",
      points: "18,6 6,18",
    },
  ],
  "ui-home": [
    {
      tag: "polygon",
      points: "4,11 12,4 20,11 20,20 4,20",
    },
  ],
  "ui-info": [
    {
      tag: "polyline",
      points: "12,11 12,19",
    },
    {
      tag: "polyline",
      points: "12,6 12,6",
    },
  ],
  "ui-me": [
    {
      tag: "polygon",
      points: "9,4 15,4 16,10 12,13 8,10",
    },
    {
      tag: "polyline",
      points: "4,21 6,15 18,15 20,21",
    },
  ],
  "ui-ok": [
    {
      tag: "polyline",
      points: "5,12 10,17 19,7",
    },
  ],
  "ui-payments": [
    {
      tag: "polygon",
      points: "3,6 21,6 21,18 3,18",
    },
    {
      tag: "polyline",
      points: "3,10 21,10",
    },
  ],
  "ui-progress": [
    {
      tag: "polyline",
      points: "4,18 10,12 14,15 20,6",
    },
  ],
  "ui-schedule": [
    {
      tag: "polygon",
      points: "4,5 20,5 20,20 4,20",
    },
    {
      tag: "polyline",
      points: "4,10 20,10",
    },
  ],
  "ui-warn": [
    {
      tag: "polygon",
      points: "12,3 22,20 2,20",
    },
    {
      tag: "polyline",
      points: "12,9 12,14",
    },
    {
      tag: "polyline",
      points: "12,17 12,17",
    },
  ],
  // ── UI pictograms drawn by the Academorix brand kit to the v2 grammar — PENDING BRAND REVIEW (kit README, open item 4). Use them; do not treat their shapes as final until the Brand Maintainer adopts them.
  "ui-bell": [
    {
      tag: "path",
      d: "M6 17v-6a6 6 0 0 1 12 0v6M4 17h16M10 21h4",
    },
  ],
  "ui-chevron": [
    {
      tag: "path",
      d: "M9 6l6 6-6 6",
    },
  ],
  "ui-download": [
    {
      tag: "path",
      d: "M12 4v11M7 10l5 5 5-5M4 20h16",
    },
  ],
  "ui-filter": [
    {
      tag: "path",
      d: "M4 5h16l-6 8v6l-4 2v-8z",
    },
  ],
  "ui-language": [
    {
      tag: "circle",
      cx: "12",
      cy: "12",
      r: "9",
    },
    {
      tag: "path",
      d: "M3 12h18M12 3c3.5 3.5 3.5 14.5 0 18M12 3c-3.5 3.5-3.5 14.5 0 18",
    },
  ],
  "ui-lock": [
    {
      tag: "path",
      d: "M5 11h14v10H5zM8 11V8a4 4 0 0 1 8 0v3",
    },
  ],
  "ui-mail": [
    {
      tag: "path",
      d: "M3 5h18v14H3zM3 6l9 7 9-7",
    },
  ],
  "ui-menu": [
    {
      tag: "path",
      d: "M4 6h16M4 12h16M4 18h16",
    },
  ],
  "ui-more": [
    {
      tag: "path",
      d: "M5 12h0M12 12h0M19 12h0",
    },
  ],
  "ui-plus": [
    {
      tag: "path",
      d: "M12 4v16M4 12h16",
    },
  ],
  "ui-search": [
    {
      tag: "circle",
      cx: "10",
      cy: "10",
      r: "6",
    },
    {
      tag: "path",
      d: "M15 15l6 6",
    },
  ],
  "ui-signout": [
    {
      tag: "path",
      d: "M10 4H4v16h6M14 8l4 4-4 4M18 12H9",
    },
  ],
  "ui-sliders": [
    {
      tag: "path",
      d: "M4 7h9M17 7h3M15 5v4M4 17h3M11 17h9M9 15v4",
    },
  ],
} as const satisfies Record<string, readonly PictogramShape[]>;

export type UiPictogramName = keyof typeof UI_PICTOGRAMS;

/** stroke-width inside the 24 viewBox for a rendered size, per the brand's size/stroke table. */
export function strokeForSize(size: number): number {
  if (size <= 16) return 2.25;
  if (size <= 20) return 2.4;
  if (size <= 24) return 2;
  return 1.875;
}

/** Full SVG markup (brand colours via CSS variables where the page used them). */
export const ILLUSTRATIONS = {
  "empty-week":
    '<svg class="spot icon-dir" viewBox="0 0 560 320" role="img" aria-label="Spot illustration: an empty week of five day columns, today in volt, with the runner mid-stride into it and a whistle"> <path d="M288 76h32M352 76h32M416 76h32M480 76h32" fill="none" stroke="var(--border)" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M272 56v208M336 56v208M400 56v208M464 56v208" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/> <rect x="209.5" y="57.5" width="61" height="37" fill="var(--mark)"/> <path d="M208 56h320v208H208zM208 96h320" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <g transform="translate(-20 74) scale(10)" fill="none" stroke="currentColor" stroke-width="0.3" stroke-linecap="square" stroke-linejoin="miter"><circle cx="16" cy="5" r="2"/><path d="M15.2 9.5L13.8 16M15 10.5l3.2 2.1L20 10M15 10.5l-3.4 1.6L10 15M13.8 16l3.6 1.6-.8 3.4M13.8 16l-3.2 2.4-3.6-1"/></g> <circle cx="64" cy="84" r="13" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="64" cy="84" r="4" fill="currentColor"/><path d="M64 71h36v13H77" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M24 286h512" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/></svg>',
  "team-pennant":
    '<svg class="spot" viewBox="0 0 560 320" role="img" aria-label="Spot illustration: three figures from the team pictogram, the middle one raising a volt pennant on its pole"> <path d="M110 290V170h60v120M390 290V170h60v120M210 290V140h140v150" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <circle cx="140" cy="130" r="22" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="420" cy="130" r="22" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="280" cy="96" r="26" fill="none" stroke="currentColor" stroke-width="3"/> <path d="M330 22h64l-14 18 14 18h-64z" fill="var(--mark)"/><path d="M330 140V20" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M40 290h480" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/></svg>',
  "welcome-register":
    '<svg class="spot" viewBox="0 0 560 320" role="img" aria-label="Spot illustration: a coach clipboard with four roster rows ticked present, one row in volt"> <rect x="186" y="123" width="188" height="42" fill="var(--mark)"/> <path d="M180 40h200v246H180zM250 22h60v28h-60z" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M198 90l8 8 14-16" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/><path d="M240 90h120" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M198 144l8 8 14-16" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/><path d="M240 144h120" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M198 198l8 8 14-16" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/><path d="M240 198h120" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M198 252l8 8 14-16" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/><path d="M240 252h120" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M24 286h512" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/></svg>',
  "welcome-family":
    '<svg class="spot" viewBox="0 0 560 320" role="img" aria-label="Spot illustration: a month calendar with one day in volt beside a payment card"> <rect x="111" y="131" width="48" height="38" fill="var(--mark)"/> <path d="M60 50h200v200H60zM60 90h200" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M110 90v160M160 90v160M210 90v160M60 130h200M60 170h200M60 210h200" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M300 120h200v126H300zM300 156h200M316 196h40v26h-40z" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M380 206h96M380 226h60" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M24 286h512" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/></svg>',
  "welcome-safety":
    '<svg class="spot" viewBox="0 0 560 320" role="img" aria-label="Spot illustration: a shield with a volt medical cross and a pickup code beside it"> <rect x="264" y="118" width="32" height="64" fill="var(--mark)"/><rect x="248" y="134" width="64" height="32" fill="var(--mark)"/> <path d="M280 36L380 68V160C380 220 330 258 280 276C230 258 180 220 180 160V68z" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M420 180h80v80h-80zM432 192h20v20h-20zM468 192h20v20h-20zM432 228h20v20h-20z" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M468 228h20M468 244h20" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M24 286h512" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/></svg>',
  "welcome-progress":
    '<svg class="spot" viewBox="0 0 560 320" role="img" aria-label="Spot illustration: four rising bars, the tallest in volt, with an upward arrow above them"> <rect x="371" y="87" width="68" height="198" fill="var(--mark)"/> <path d="M100 286V226h70v60M190 286V186h70v100M280 286V136h70v150M370 286V86h70v200" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M100 200L190 160L280 110L370 60L440 34M408 34h32v32" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M24 286h512" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/></svg>',
  "primer-camera":
    '<svg class="spot" viewBox="0 0 560 320" role="img" aria-label="Spot illustration: a phone with a viewfinder framing a QR code, one module in volt"> <rect x="292" y="114" width="24" height="24" fill="var(--mark)"/> <path d="M200 20h160v262H200zM228 80V50h30M302 50h30v30M332 144v30h-30M258 174h-30v-30" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M244 66h24v24h-24zM292 66h24v24h-24zM244 114h24v24h-24z" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <circle cx="280" cy="232" r="16" fill="none" stroke="currentColor" stroke-width="3"/> <path d="M24 286h512" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/></svg>',
  "primer-calendar":
    '<svg class="spot" viewBox="0 0 560 320" role="img" aria-label="Spot illustration: a calendar page with a volt day holding a plus for an added event"> <rect x="318" y="201" width="71" height="68" fill="var(--mark)"/> <path d="M170 50h220v220H170zM170 100h220M220 36v28M340 36v28M353 220v30M338 235h30" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M243 100v170M317 100v170M170 150h220M170 200h220" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M24 286h512" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/></svg>',
  "primer-biometric":
    '<svg class="spot" viewBox="0 0 560 320" role="img" aria-label="Spot illustration: face-scan corners around a face with a volt scan band below"> <rect x="190" y="214" width="180" height="12" fill="var(--mark)"/> <path d="M180 80V40h40M340 40h40v40M380 220v40h-40M220 260h-40v-40" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <circle cx="280" cy="120" r="34" fill="none" stroke="currentColor" stroke-width="3"/> <path d="M262 138q18 14 36 0M280 118v12M266 108v2M294 108v2M230 250c0-30 20-44 50-44s50 14 50 44" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M24 286h512" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/></svg>',
  "primer-profile":
    '<svg class="spot" viewBox="0 0 560 320" role="img" aria-label="Spot illustration: an ID card with a portrait circle, name lines and a volt tag"> <rect x="280" y="200" width="70" height="28" fill="var(--mark)"/> <path d="M120 70h320v190H120zM280 110h110" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <circle cx="200" cy="140" r="30" fill="none" stroke="currentColor" stroke-width="3"/> <path d="M160 240c0-24 18-36 40-36s40 12 40 36" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M280 140h130M280 170h100" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M24 286h512" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/></svg>',
  "primer-children":
    '<svg class="spot" viewBox="0 0 560 320" role="img" aria-label="Spot illustration: a tall guardian figure and two smaller child figures from the team pictogram, hand in volt"> <rect x="210" y="196" width="40" height="14" fill="var(--mark)"/> <path d="M130 290V140h80v150M250 290V210h56v80M340 290V230h50v60" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <circle cx="170" cy="100" r="28" fill="none" stroke="currentColor" stroke-width="3"/> <circle cx="278" cy="182" r="20" fill="none" stroke="currentColor" stroke-width="3"/> <circle cx="365" cy="205" r="17" fill="none" stroke="currentColor" stroke-width="3"/> <path d="M24 286h512" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/></svg>',
  "primer-kiosk":
    '<svg class="spot" viewBox="0 0 560 320" role="img" aria-label="Spot illustration: a front desk tablet on a stand with a volt check-in tick"> <rect x="250" y="80" width="60" height="60" fill="var(--mark)"/> <path d="M170 40h220v150H170zM280 190v96M262 110l12 12 24-26" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M186 56h188v118H186z" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/> <path d="M24 286h512" fill="none" stroke="var(--border)" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/></svg>',
  "app-icon":
    '<svg width="180" height="180" viewBox="0 0 64 64" role="img" aria-label="Academorix app icon, 180 px"><rect width="64" height="64" rx="14.4" fill="var(--volt)"/><g transform="translate(12 12) scale(0.625)" fill="var(--ink)"><path d="M4 56 L26 8 H38 L16 56 Z"/><path d="M26 8 H38 L50 56 H38 Z"/><path d="M0 42 L3.21 35 H40 V42 Z"/><path d="M44 18 L46.75 12 H62 L59.25 18 Z"/></g></svg>',
} as const;

export type IllustrationName = keyof typeof ILLUSTRATIONS;

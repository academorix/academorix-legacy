/**
 * The Apps store's app icon family (ACA-2603; apps/academorix/docs/src/internal/standards/ui.md "App icon tile"): one tile for each of
 * our own apps, extracted verbatim from the board AppsStoreIcons (landing canvas v94, owner approved
 * 29 Nov 2026). Do not redraw: a new app gets its tile on the board first, then here.
 *
 * Every tile is the same frame: the dark illustration panel, four thin backdrop bars and three
 * unequal speed bars on the brand lean (`APP_ICON_BACKDROP`), and one object in brand lime about half
 * the tile. The object is either drawn on the lean in illustration tones (`lean`, an illustration
 * object of the brand set) or a unit pictogram set upright on the tile in the primary tone (`glyph`).
 * One tile (`ownBars`) is a pictogram that carries its own speed bars, so it draws no backdrop.
 *
 * Colours are illustration tokens only (`--illustration-*`, ./illustrations.css): the tile wears the
 * dark set on light and dark pages alike. The corner is `--radius-app-tile` (22.5 %, ./tokens.css).
 * From 40 px the bars show; at 32 px and below they drop and the object fills the tile
 * (`APP_ICON_FRAME.smallViewBox`). Right to left, the art mirrors. Attribute names are React's.
 *
 * Partner apps never get a tile: they show their own mark (provider-marks.ts) or their name.
 */

/** The 25 apps of the family, in the board's order (by store category). */
export type AppIconName =
  | "ads-connector"
  | "guided-onboarding"
  | "payments"
  | "accounting"
  | "payroll-wps"
  | "white-label"
  | "own-domain"
  | "own-email-sender"
  | "branded-store-app"
  | "text-messages"
  | "email-delivery"
  | "whatsapp"
  | "calendar"
  | "wearables"
  | "live-streaming"
  | "video-analysis"
  | "developer-api"
  | "automation"
  | "premium-support"
  | "support-desk"
  | "extra-branch"
  | "extra-staff-logins"
  | "extra-academy"
  | "background-checks"
  | "identity-checks";

export const APP_ICON_NAMES: readonly AppIconName[] = [
  "ads-connector",
  "guided-onboarding",
  "payments",
  "accounting",
  "payroll-wps",
  "white-label",
  "own-domain",
  "own-email-sender",
  "branded-store-app",
  "text-messages",
  "email-delivery",
  "whatsapp",
  "calendar",
  "wearables",
  "live-streaming",
  "video-analysis",
  "developer-api",
  "automation",
  "premium-support",
  "support-desk",
  "extra-branch",
  "extra-staff-logins",
  "extra-academy",
  "background-checks",
  "identity-checks",
];

/** An illustration tone an object's shape is painted in (`--illustration-<tone>`). */
export type AppIconTone = "cutout" | "primary" | "shade-1" | "shade-2";

/** One shape of a tile, with its React attributes and, on the lean, its tone. */
export interface AppIconShape {
  readonly tag: "circle" | "ellipse" | "path" | "polygon" | "polyline" | "rect";
  readonly attrs: Readonly<Record<string, string>>;
  /** The fill tone; a glyph's shapes take the primary tone from the glyph. */
  readonly fill?: AppIconTone;
  /** The stroke tone (with `attrs.fill` "none"). */
  readonly stroke?: AppIconTone;
}

/** A tile's object: shapes on the lean, a pictogram glyph upright on the tile, or both. */
export interface AppIconArt {
  /** The object carries its own speed bars: the backdrop is not drawn. */
  readonly ownBars?: true;
  /** Shapes drawn on the lean (inside `APP_ICON_FRAME.lean`), after the backdrop. */
  readonly lean: readonly AppIconShape[];
  /** A unit pictogram set on the tile (its own transform), painted in the primary tone. */
  readonly glyph?: { readonly transform: string; readonly shapes: readonly AppIconShape[] };
}

/** The frame every tile shares. */
export const APP_ICON_FRAME: {
  readonly viewBox: string;
  readonly smallViewBox: string;
  readonly lift: string;
  readonly lean: string;
  readonly barsFrom: number;
} = {
  /** The tile with its bars (40 px and up). */
  viewBox: "0 0 280 280",
  /** The object alone, filling the tile (32 px and below). */
  smallViewBox: "46 50 190 190",
  /** The whole drawing sits 20 units down the tile. */
  lift: "translate(0 20)",
  /** The brand lean of the illustrations: 10 degrees. */
  lean: "translate(21.16 0) skewX(-10)",
  /** The smallest size, in px, that still shows the bars. */
  barsFrom: 40,
};

/** The four backdrop bars and the three speed bars, on the lean, in paint order. */
export const APP_ICON_BACKDROP: readonly {
  readonly tone: "backdrop" | "shade-1" | "shade-2";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}[] = [
  { tone: "backdrop", x: 32, y: 20, width: 16, height: 40 },
  { tone: "backdrop", x: 220, y: 20, width: 16, height: 60 },
  { tone: "backdrop", x: 230, y: 150, width: 16, height: 60 },
  { tone: "backdrop", x: 40, y: 182, width: 16, height: 40 },
  { tone: "shade-2", x: 28, y: 90, width: 40, height: 14 },
  { tone: "shade-1", x: 12, y: 118, width: 56, height: 14 },
  { tone: "shade-2", x: 36, y: 146, width: 32, height: 14 },
];

/** Each app's object, as the board draws it. */
export const APP_ICONS: Readonly<Record<AppIconName, AppIconArt>> = {
  // Ads connector
  "ads-connector": {
    lean: [],
    glyph: {
      transform: "translate(62 46) scale(6.6)",
      shapes: [
        {
          tag: "path",
          attrs: {
            fillRule: "evenodd",
            d: "M3.7 4L23.7 4L16 12L8 12ZM7.28 6L19.28 6L15.43 10L9.43 10Z",
          },
        },
        { tag: "polygon", attrs: { points: "10,12 14,12 12.09,21 8.09,21" } },
      ],
    },
  },
  // Guided onboarding
  "guided-onboarding": {
    lean: [
      {
        tag: "rect",
        attrs: { x: "130", y: "46", width: "20", height: "30", rx: "3" },
        fill: "shade-1",
      },
      {
        tag: "rect",
        attrs: {
          x: "180",
          y: "70",
          width: "16",
          height: "24",
          rx: "3",
          transform: "rotate(45 188 82)",
        },
        fill: "shade-1",
      },
      { tag: "circle", attrs: { cx: "140", cy: "134", r: "62" }, fill: "primary" },
      {
        tag: "polyline",
        attrs: {
          points: "140,94 140,134 168,150",
          fill: "none",
          strokeWidth: "14",
          strokeLinejoin: "miter",
          strokeLinecap: "butt",
        },
        stroke: "cutout",
      },
    ],
  },
  // Payments
  payments: {
    lean: [
      {
        tag: "rect",
        attrs: { x: "78", y: "78", width: "128", height: "94", rx: "10" },
        fill: "primary",
      },
      {
        tag: "path",
        attrs: {
          d: "M78 108H206",
          fill: "none",
          strokeWidth: "16",
          strokeLinejoin: "miter",
          strokeLinecap: "butt",
        },
        stroke: "cutout",
      },
      {
        tag: "rect",
        attrs: { x: "96", y: "136", width: "30", height: "20", rx: "3" },
        fill: "cutout",
      },
    ],
  },
  // Accounting
  accounting: {
    lean: [],
    glyph: {
      transform: "translate(62 46) scale(6.6)",
      shapes: [
        {
          tag: "path",
          attrs: {
            fillRule: "evenodd",
            d: "M5.91 3L21.91 3L18.09 21L14.72 18L10.09 21L6.72 18L2.09 21ZM7.49 5L19.49 5L16.94 17L15.26 15.5L10.62 18.5L7.26 15.5L4.94 17Z",
          },
        },
        { tag: "polygon", attrs: { points: "9.06,7 17.06,7 16.64,9 8.64,9" } },
        { tag: "polygon", attrs: { points: "8.21,11 13.21,11 12.79,13 7.79,13" } },
      ],
    },
  },
  // Payroll and WPS
  "payroll-wps": {
    lean: [],
    glyph: {
      transform: "translate(62 46) scale(6.6)",
      shapes: [
        {
          tag: "path",
          attrs: {
            fillRule: "evenodd",
            d: "M3.49 5L15.99 5L13.01 19L0.51 19ZM5.06 7L13.56 7L11.44 17L2.94 17Z",
          },
        },
        { tag: "polygon", attrs: { points: "2.64,9 15.14,9 14.71,11 2.21,11" } },
        { tag: "polygon", attrs: { points: "4.79,13 9.79,13 9.36,15 4.36,15" } },
        { tag: "polygon", attrs: { points: "17.21,11 23.21,11 22.79,13 16.79,13" } },
        { tag: "polygon", attrs: { points: "19.64,9 21.64,9 20.36,15 18.36,15" } },
      ],
    },
  },
  // White label
  "white-label": {
    lean: [],
    glyph: {
      transform: "translate(62 46) scale(6.6)",
      shapes: [
        {
          tag: "path",
          attrs: {
            fillRule: "evenodd",
            d: "M3.28 6L23.28 6L18 12L20.72 18L0.72 18L6 12ZM6.59 8L19.11 8L15.6 12L17.41 16L4.89 16L8.4 12Z",
          },
        },
      ],
    },
  },
  // Own domain
  "own-domain": {
    lean: [],
    glyph: {
      transform: "translate(62 46) scale(6.6)",
      shapes: [
        {
          tag: "path",
          attrs: {
            fillRule: "evenodd",
            d: "M3.28 6L23.28 6L20.72 18L0.72 18ZM4.85 8L20.85 8L19.15 16L3.15 16Z",
          },
        },
        { tag: "polygon", attrs: { points: "6.21,11 13.21,11 12.79,13 5.79,13" } },
        { tag: "circle", attrs: { cx: "17", cy: "12", r: "1.5" } },
      ],
    },
  },
  // Own email sender
  "own-email-sender": {
    ownBars: true,
    lean: [],
    glyph: {
      transform: "translate(62 46) scale(6.6)",
      shapes: [
        {
          tag: "path",
          attrs: {
            fillRule: "evenodd",
            d: "M10.28 6L23.28 6L20.72 18L7.72 18ZM11.85 8L20.85 8L19.15 16L10.15 16Z",
          },
        },
        {
          tag: "polygon",
          attrs: { points: "10.92,9.25 15.11,13.84 21.25,9.25 20.24,7.75 15.68,11.16 12.57,7.75" },
        },
        { tag: "polygon", attrs: { points: "3.06,7 7.56,7 7.14,9 2.64,9" } },
        { tag: "polygon", attrs: { points: "3.71,11 6.71,11 6.29,13 3.29,13" } },
        { tag: "polygon", attrs: { points: "4.36,15 5.86,15 5.44,17 3.94,17" } },
      ],
    },
  },
  // Branded store app
  "branded-store-app": {
    lean: [],
    glyph: {
      transform: "translate(62 46) scale(6.6)",
      shapes: [
        {
          tag: "path",
          attrs: {
            fillRule: "evenodd",
            d: "M8.13 2L20.13 2L15.87 22L3.87 22ZM9.7 4L17.7 4L14.72 18L6.72 18ZM11.3 20.46L10.52 21.1L9.61 21.1L9.1 20.46L9.3 19.54L10.08 18.9L10.99 18.9L11.5 19.54Z",
          },
        },
        { tag: "polygon", attrs: { points: "12.28,6 14.28,6 13.21,11 11.21,11" } },
        { tag: "polygon", attrs: { points: "9.21,11 15.21,11 11.26,15.5" } },
      ],
    },
  },
  // Text messages
  "text-messages": {
    lean: [],
    glyph: {
      transform: "translate(62 46) scale(6.6)",
      shapes: [
        {
          tag: "path",
          attrs: {
            fillRule: "evenodd",
            d: "M3.7 4L23.7 4L20.94 17L0.94 17ZM5.28 6L21.28 6L19.36 15L3.36 15Z",
          },
        },
        { tag: "polygon", attrs: { points: "7.06,7 11.06,7 10.64,9 6.64,9" } },
        { tag: "polygon", attrs: { points: "6.21,11 17.21,11 16.79,13 5.79,13" } },
        { tag: "polygon", attrs: { points: "3.94,17 8.94,17 3.09,21" } },
      ],
    },
  },
  // Email delivery
  "email-delivery": {
    lean: [],
    glyph: {
      transform: "translate(62 46) scale(6.6)",
      shapes: [
        {
          tag: "path",
          attrs: {
            fillRule: "evenodd",
            d: "M3.49 5L23.49 5L20.51 19L0.51 19ZM5.06 7L21.06 7L18.94 17L2.94 17Z",
          },
        },
        {
          tag: "polygon",
          attrs: { points: "5.07,8.79 11.41,14.77 20.3,8.79 19.4,7.21 11.95,12.23 6.64,7.21" },
        },
      ],
    },
  },
  // WhatsApp
  whatsapp: {
    lean: [],
    glyph: {
      transform: "translate(62 46) scale(6.6)",
      shapes: [
        {
          tag: "path",
          attrs: {
            fillRule: "evenodd",
            d: "M3.7 4L23.7 4L20.72 18L0.72 18ZM5.28 6L21.28 6L19.15 16L3.15 16Z",
          },
        },
        { tag: "polygon", attrs: { points: "7.85,8 9.85,8 9.43,10 7.43,10" } },
        { tag: "polygon", attrs: { points: "11.85,8 13.85,8 13.43,10 11.43,10" } },
        { tag: "polygon", attrs: { points: "15.85,8 17.85,8 17.43,10 15.43,10" } },
        { tag: "polygon", attrs: { points: "7,12 9,12 8.57,14 6.57,14" } },
        { tag: "polygon", attrs: { points: "11,12 13,12 12.57,14 10.57,14" } },
        { tag: "polygon", attrs: { points: "15,12 17,12 16.57,14 14.57,14" } },
        { tag: "polygon", attrs: { points: "15.72,18 20.72,18 19.87,22" } },
      ],
    },
  },
  // Calendar
  calendar: {
    lean: [
      {
        tag: "rect",
        attrs: { x: "82", y: "62", width: "116", height: "138", rx: "8" },
        fill: "primary",
      },
      {
        tag: "rect",
        attrs: { x: "106", y: "46", width: "14", height: "30", rx: "3" },
        fill: "shade-1",
      },
      {
        tag: "rect",
        attrs: { x: "160", y: "46", width: "14", height: "30", rx: "3" },
        fill: "shade-1",
      },
      {
        tag: "path",
        attrs: {
          d: "M82 98H198",
          fill: "none",
          strokeWidth: "10",
          strokeLinejoin: "miter",
          strokeLinecap: "butt",
        },
        stroke: "cutout",
      },
      {
        tag: "path",
        attrs: {
          d: "M140 124V176",
          fill: "none",
          strokeWidth: "16",
          strokeLinejoin: "miter",
          strokeLinecap: "butt",
        },
        stroke: "cutout",
      },
      {
        tag: "path",
        attrs: {
          d: "M114 150H166",
          fill: "none",
          strokeWidth: "16",
          strokeLinejoin: "miter",
          strokeLinecap: "butt",
        },
        stroke: "cutout",
      },
    ],
  },
  // Wearables
  wearables: {
    lean: [
      {
        tag: "path",
        attrs: {
          d: "M96.75 170.25A64 64 0 1 1 187.25 170.25L173.1 156.1A44 44 0 1 0 110.9 156.1Z",
        },
        fill: "primary",
      },
      { tag: "path", attrs: { d: "M133 116L180 88L151 134Z" }, fill: "shade-1" },
      { tag: "circle", attrs: { cx: "142", cy: "125", r: "14" }, fill: "shade-1" },
    ],
  },
  // Live streaming
  "live-streaming": {
    lean: [],
    glyph: {
      transform: "translate(62 46) scale(6.6)",
      shapes: [
        {
          tag: "polygon",
          attrs: { points: "15.62,7.57 17.78,12 13.74,16.43 15.13,17.57 20.22,12 17.5,6.43" },
        },
        {
          tag: "polygon",
          attrs: { points: "8.87,6.43 3.78,12 6.5,17.57 8.38,16.43 6.22,12 10.26,7.57" },
        },
        { tag: "circle", attrs: { cx: "12", cy: "12", r: "2.5" } },
      ],
    },
  },
  // Video analysis
  "video-analysis": {
    lean: [
      { tag: "circle", attrs: { cx: "104", cy: "72", r: "24" }, fill: "shade-1" },
      { tag: "circle", attrs: { cx: "104", cy: "72", r: "8" }, fill: "cutout" },
      { tag: "circle", attrs: { cx: "150", cy: "72", r: "24" }, fill: "shade-1" },
      { tag: "circle", attrs: { cx: "150", cy: "72", r: "8" }, fill: "cutout" },
      { tag: "path", attrs: { d: "M168 122L206 100V176L168 154Z" }, fill: "shade-1" },
      {
        tag: "rect",
        attrs: { x: "78", y: "92", width: "96", height: "92", rx: "10" },
        fill: "primary",
      },
      { tag: "path", attrs: { d: "M112 116L146 138L112 160Z" }, fill: "cutout" },
    ],
  },
  // Developer API
  "developer-api": {
    lean: [],
    glyph: {
      transform: "translate(62 46) scale(6.6)",
      shapes: [
        {
          tag: "path",
          attrs: {
            fillRule: "evenodd",
            d: "M3.91 3L23.91 3L20.09 21L0.09 21ZM5.49 5L21.49 5L18.51 19L2.51 19Z",
          },
        },
        {
          tag: "polygon",
          attrs: { points: "6.99,8.71 9.59,12 5.59,15.29 6.71,16.71 12.41,12 8.71,7.29" },
        },
        { tag: "polygon", attrs: { points: "12.36,15 17.36,15 16.94,17 11.94,17" } },
      ],
    },
  },
  // Automation
  automation: {
    lean: [
      {
        tag: "rect",
        attrs: { x: "78", y: "58", width: "128", height: "58", rx: "29" },
        fill: "primary",
      },
      { tag: "circle", attrs: { cx: "177", cy: "87", r: "18" }, fill: "cutout" },
      {
        tag: "rect",
        attrs: { x: "78", y: "134", width: "128", height: "58", rx: "29" },
        fill: "shade-2",
      },
      { tag: "circle", attrs: { cx: "107", cy: "163", r: "18" }, fill: "cutout" },
    ],
  },
  // Premium support
  "premium-support": {
    lean: [],
    glyph: {
      transform: "translate(62 46) scale(6.6)",
      shapes: [
        {
          tag: "path",
          attrs: {
            fillRule: "evenodd",
            d: "M2.94 17L4 12L7.85 8L17.85 8L20 12L18.94 17ZM5.36 15L5.86 12.67L8.43 10L16.43 10L17.86 12.67L17.36 15Z",
          },
        },
        { tag: "polygon", attrs: { points: "10.7,4 16.7,4 16.28,6 10.28,6" } },
        { tag: "polygon", attrs: { points: "12.28,6 14.28,6 13.85,8 11.85,8" } },
        { tag: "polygon", attrs: { points: "0.51,19 20.51,19 19.87,22 -0.13,22" } },
      ],
    },
  },
  // Support desk
  "support-desk": {
    lean: [
      { tag: "path", attrs: { d: "M78 200V140L100 70H184L206 140V200Z" }, fill: "primary" },
      {
        tag: "path",
        attrs: { d: "M100 136L113 88H171L184 136H164A22 22 0 0 1 120 136Z" },
        fill: "cutout",
      },
    ],
  },
  // Extra branch
  "extra-branch": {
    lean: [
      { tag: "ellipse", attrs: { cx: "142", cy: "194", rx: "44", ry: "10" }, fill: "shade-1" },
      {
        tag: "path",
        attrs: {
          d: "M142 44C108 44 86 68 86 100C86 142 142 192 142 192C142 192 198 142 198 100C198 68 176 44 142 44Z",
        },
        fill: "primary",
      },
      { tag: "circle", attrs: { cx: "142", cy: "100", r: "22" }, fill: "cutout" },
    ],
  },
  // Extra staff logins
  "extra-staff-logins": {
    lean: [],
    glyph: {
      transform: "translate(62 46) scale(6.6)",
      shapes: [
        {
          tag: "path",
          attrs: {
            fillRule: "evenodd",
            d: "M12.52 14.28L8.61 17.5L4.05 17.5L1.52 14.28L2.48 9.72L6.39 6.5L10.95 6.5L13.48 9.72ZM10.69 13.45L8.21 15.5L5.31 15.5L3.69 13.45L4.31 10.55L6.79 8.5L9.69 8.5L11.31 10.55Z",
          },
        },
        { tag: "polygon", attrs: { points: "13.21,11 22.21,11 21.79,13 12.79,13" } },
        { tag: "polygon", attrs: { points: "16.79,13 18.79,13 17.94,17 15.94,17" } },
        { tag: "polygon", attrs: { points: "20.29,13 22.29,13 21.65,16 19.65,16" } },
      ],
    },
  },
  // Extra academy
  "extra-academy": {
    lean: [
      {
        tag: "path",
        attrs: {
          d: "M78 50H112L140 62L168 50H202V130C202 168 172 192 140 204C108 192 78 168 78 130Z",
        },
        fill: "primary",
      },
      {
        tag: "path",
        attrs: {
          d: "M140 88L148.2 110.7L172.3 111.5L153.3 126.3L160 149.5L140 136L120 149.5L126.7 126.3L107.7 111.5L131.8 110.7Z",
        },
        fill: "cutout",
      },
    ],
  },
  // Background checks
  "background-checks": {
    lean: [],
    glyph: {
      transform: "translate(62 46) scale(6.6)",
      shapes: [
        {
          tag: "path",
          attrs: {
            fillRule: "evenodd",
            d: "M17.72 13.31L12.04 18L5.41 18L1.72 13.31L3.13 6.69L8.81 2L15.44 2L19.13 6.69ZM15.9 12.49L11.64 16L6.66 16L3.9 12.49L4.95 7.51L9.22 4L14.19 4L16.95 7.51Z",
          },
        },
        { tag: "polygon", attrs: { points: "13.47,16.56 17.8,22.06 20.37,19.94 16.04,14.44" } },
        {
          tag: "polygon",
          attrs: { points: "5.86,15 6.39,12.5 8.21,11 12.21,11 13.39,12.5 12.86,15" },
        },
        { tag: "circle", attrs: { cx: "10.94", cy: "7.6", r: "2" } },
      ],
    },
  },
  // Identity checks
  "identity-checks": {
    lean: [
      {
        tag: "rect",
        attrs: { x: "78", y: "74", width: "128", height: "102", rx: "10" },
        fill: "primary",
      },
      { tag: "circle", attrs: { cx: "112", cy: "110", r: "14" }, fill: "cutout" },
      { tag: "path", attrs: { d: "M90 156A22 22 0 0 1 134 156Z" }, fill: "cutout" },
      {
        tag: "path",
        attrs: {
          d: "M152 106H190",
          fill: "none",
          strokeWidth: "12",
          strokeLinejoin: "miter",
          strokeLinecap: "butt",
        },
        stroke: "cutout",
      },
      {
        tag: "path",
        attrs: {
          d: "M152 132H178",
          fill: "none",
          strokeWidth: "12",
          strokeLinejoin: "miter",
          strokeLinecap: "butt",
        },
        stroke: "cutout",
      },
    ],
  },
};

/**
 * The store's own tile (not an app of the family): the "Apps and plans" unit pictogram of the brand set
 * on the same frame, drawn by the empty search's request (board AppsStoreRequest, ACA-2607). Extracted
 * verbatim from the board; never used for an app.
 */
export const APPS_AND_PLANS_TILE: AppIconArt = {
  lean: [],
  glyph: {
    transform: "translate(62 46) scale(6.6)",
    shapes: [
      {
        tag: "path",
        attrs: {
          fillRule: "evenodd",
          d: "M12.79 13L21.79 13L20.09 21L11.09 21ZM14.36 15L19.36 15L18.51 19L13.51 19Z",
        },
      },
      { tag: "polygon", attrs: { points: "3.91,3 12.91,3 11.21,11 2.21,11" } },
      { tag: "polygon", attrs: { points: "14.91,3 23.91,3 22.21,11 13.21,11" } },
      { tag: "polygon", attrs: { points: "1.79,13 10.79,13 9.09,21 0.09,21" } },
    ],
  },
};

/** True when `value` names a tile of the family. */
export function isAppIconName(value: string): value is AppIconName {
  return APP_ICON_NAMES.some((name) => name === value);
}

/** The CSS value of a tone: `var(--illustration-<tone>)`. */
export function appIconVar(tone: AppIconTone | "backdrop" | "panel"): string {
  return `var(--illustration-${tone})`;
}

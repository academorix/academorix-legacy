import { color, dark } from "../tokens";
import { ACADEMORIX_BRAND, type EmailBrand } from "./brand";

/*
 * Light and dark, in every client (docs/EMAILS.md "Light and dark"). The inline styles are the
 * light scheme. This sheet is the dark scheme: it declares both schemes and restyles the hooked
 * elements under `prefers-color-scheme: dark` (Apple Mail, iOS Mail and the other clients that
 * honour it) and under Outlook.com / Outlook mobile's `[data-ogsc]` (text) and `[data-ogsb]`
 * (ground) markers. Clients that do neither recolour the light scheme themselves, so the light
 * scheme is built to survive that:
 *
 *   - text sits on a plain `background-color`, never on an opaque gradient, so a client that
 *     rewrites colours rewrites the text and its ground together;
 *   - an image cannot be rewritten, so its ground is locked instead (`lockedGround`: a
 *     same-colour gradient, which those clients leave alone): the academy logo's tile and the
 *     Academorix wordmark's band;
 *   - every text-on-brand pair is chosen by contrast and still reads after the lightness flip
 *     that `forcedDark` models (`brand.ts`).
 *
 * Every element that sets a colour inline carries one of these hooks; a test fails otherwise.
 */
export const DARK_HOOK = {
  /** The page ground (body). */
  page: "ax-page",
  /** The academy band: a plain brand ground under the academy name. */
  header: "ax-header",
  /** The Academorix band: a locked night ground under the wordmark image. Never restyled. */
  headerLocked: "ax-header-locked",
  headerText: "ax-header-text",
  /** The slanted bars on the band: translucent texture, no text. Never restyled. */
  bars: "ax-bars",
  /** The sheet that holds the band, the card and the footer. */
  sheet: "ax-sheet",
  /** The card the message sits on, overlapping the band's lower edge. */
  card: "ax-card",
  text: "ax-text",
  muted: "ax-muted",
  /** A hairline (table rows, dividers, boxes). */
  rule: "ax-rule",
  /** A quiet box inside the card: the note, the who row, the facts summary. */
  note: "ax-note",
  /** The sender's soft pair: the kicker pill, step numbers, avatar initials. */
  soft: "ax-soft",
  cta: "ax-cta",
  ctaDanger: "ax-cta-danger",
  link: "ax-link",
  /** The Academorix mark's first letter in the signature. */
  mark: "ax-mark",
  /** A locked ground under an image. Never restyled. */
  tile: "ax-tile",
} as const;

/** `plain` is the sender's own soft pair (`DARK_HOOK.soft`); the rest are fixed status colours. */
export type ChipTone = "plain" | "neutral" | "success" | "warning" | "danger";

/** The status chips: light pair inline, dark pair in the sheet. */
export const CHIP: Record<
  Exclude<ChipTone, "plain">,
  { hook: string; bg: string; fg: string; darkBg: string; darkFg: string }
> = {
  neutral: {
    hook: "ax-chip-neutral",
    bg: color.volt100,
    fg: color.volt900,
    darkBg: dark.accentSoft,
    darkFg: color.chalk,
  },
  success: {
    hook: "ax-chip-success",
    bg: color.successSoft,
    fg: color.successSoftForeground,
    darkBg: dark.successSoft,
    darkFg: color.chalk,
  },
  warning: {
    hook: "ax-chip-warning",
    bg: color.warningSoft,
    fg: color.warningSoftForeground,
    darkBg: dark.warningSoft,
    darkFg: color.chalk,
  },
  danger: {
    hook: "ax-chip-danger",
    bg: color.dangerSoft,
    fg: color.dangerSoftForeground,
    darkBg: dark.dangerSoft,
    darkFg: color.chalk,
  },
};

/** The failed-payment button: the same pair in both schemes (white on danger red). */
export const DANGER_CTA = { fill: color.danger, label: "#ffffff" } as const;

type Rule = readonly [hook: string, text: string | null, ground: string | null];

/** The dark scheme, one rule per hook: what Outlook marks as text, and what it marks as ground. */
function darkRules(b: EmailBrand): Rule[] {
  const d = b.dark;
  const h = DARK_HOOK;
  return [
    [h.page, `color: ${color.chalk}`, `background-color: ${color.night}`],
    [h.sheet, null, `background-color: ${dark.surface}; border-color: ${dark.border}`],
    [h.card, null, `background-color: ${dark.surfaceSecondary}; border-color: ${dark.border}`],
    [h.text, `color: ${color.chalk}`, null],
    [h.muted, `color: ${dark.muted}`, null],
    [h.rule, null, `border-color: ${dark.border}`],
    [h.note, null, `background-color: ${dark.surfaceTertiary}`],
    [h.header, null, `background-color: ${d.band}`],
    [h.headerText, `color: ${d.bandForeground}`, null],
    [h.soft, `color: ${d.softForeground}`, `background-color: ${d.soft}`],
    [
      h.cta,
      `color: ${d.accentForeground}`,
      `background-color: ${d.accent}; border-color: ${d.accentBorder}`,
    ],
    [
      h.ctaDanger,
      `color: ${DANGER_CTA.label}`,
      `background-color: ${DANGER_CTA.fill}; border-color: ${DANGER_CTA.fill}`,
    ],
    [h.link, `color: ${d.link}`, null],
    [h.mark, `color: ${ACADEMORIX_BRAND.dark.link}`, null],
    ...Object.values(CHIP).map((c): Rule => [
      c.hook,
      `color: ${c.darkFg}`,
      `background-color: ${c.darkBg}`,
    ]),
  ];
}

const important = (declarations: string) =>
  declarations
    .split("; ")
    .map((d) => `${d} !important`)
    .join("; ");

/**
 * The `<style>` body for `<Head>`, in the sender's colours (an academy's band, button and links;
 * else Academorix's). Brand values are plain hex (`brandOf` drops anything else), so nothing here
 * can close the sheet. Kept well under the size at which Gmail drops a style block.
 */
export function darkModeCss(b: EmailBrand = ACADEMORIX_BRAND): string {
  const rules = darkRules(b);
  const media = rules.map(
    ([hook, text, ground]) =>
      `.${hook} { ${important([text, ground].filter(Boolean).join("; "))}; }`,
  );
  // Outlook.com and the Outlook apps: `data-ogsc` where they recoloured text, `data-ogsb` grounds.
  const outlook = rules.flatMap(([hook, text, ground]) => [
    ...(text ? [`[data-ogsc] .${hook} { ${important(text)}; }`] : []),
    ...(ground ? [`[data-ogsb] .${hook} { ${important(ground)}; }`] : []),
  ]);
  return [
    ":root { color-scheme: light dark; supported-color-schemes: light dark; }",
    // The light page ground for the body itself (its inline style is not ours to hook).
    `body { background-color: ${color.paper}; }`,
    `@media (prefers-color-scheme: dark) {\n${media.join("\n")}\n}`,
    ...outlook,
  ].join("\n");
}

/** The Academorix sheet (no academy palette). */
export const DARK_MODE_CSS = darkModeCss();

/**
 * Inline ground for an image: a same-colour gradient on top of the solid colour. Clients that
 * recolour an email rewrite `background-color` but leave `background-image` alone, so the ground
 * stays the one the image was made for. Never use it under text: the text would be recoloured
 * and its ground would not (the dark-on-purple academy name of 2026-11-11).
 */
export const lockedGround = (hex: string) =>
  ({ backgroundColor: hex, backgroundImage: `linear-gradient(${hex}, ${hex})` }) as const;

/** The brand motif's lean, in degrees from vertical. */
const LEAN = 12;

/**
 * One slanted bar of the band's texture, as CSS: a translucent stripe drawn by a gradient in a
 * box just wide enough for its lean, so no image is fetched and nothing breaks when images are
 * blocked. It leans forward in the reading direction (mirrored for right-to-left). Clients
 * without gradients (Outlook for Windows) show the plain band. It carries no text, and being
 * translucent it lets the band's own colour through, whatever a client turns that into.
 */
export function barStyle(width: number, height: number, tint: string, rtl: boolean) {
  const run = height * Math.tan((LEAN * Math.PI) / 180);
  const box = width + run;
  const angle = ((rtl ? 90 - LEAN : 90 + LEAN) * Math.PI) / 180;
  const [dx, dy] = [Math.sin(angle), -Math.cos(angle)];
  const length = Math.abs(box * dx) + Math.abs(height * dy);
  // Where the bar's two top corners fall along the gradient line.
  const at = (x: number) => ((x - box / 2) * dx + (-height / 2) * dy + length / 2).toFixed(1);
  const [from, to] = rtl ? [at(0), at(width)] : [at(run), at(box)];
  return {
    width: Math.ceil(box),
    height,
    fontSize: 0,
    lineHeight: 0,
    backgroundImage: `linear-gradient(${rtl ? 90 - LEAN : 90 + LEAN}deg, transparent ${from}px, ${tint} ${from}px, ${tint} ${to}px, transparent ${to}px)`,
  } as const;
}

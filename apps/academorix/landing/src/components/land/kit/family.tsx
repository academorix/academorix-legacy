/**
 * The "by Academorix" product family (owner, 15 Nov 2026; boards LandProductFamilyP1..P3, files
 * and rules in the design canvas's brand-family/README.md). The A symbol stays the only logo: a
 * product carries its glyph, its word and the signature "by Academorix". Ten products (owner,
 * 16 Nov 2026): Pay, Studio, Sites, Shop, Showcase, Oversight, Planner, Community, Desk and Video.
 *
 * - `FamilyLockup`  glyph · WORD · by Academorix: `horizontal` (one line, bars and bands),
 *                   `stacked` (a sign-in, the family strip), `compact` ("by" and the A, small
 *                   surfaces)
 * - `FamilyGlyph`   the glyph alone (16 px smallest; the 16-grid drawing at exactly 16 and 32 px)
 * - `Signature`     "by Academorix" alone (`compact`: "by" and the A)
 *
 * The artwork is the brand package's own outlined files (registered assets in
 * `public/brand/family/`, sizes in ./family-files.ts): never retyped, never recoloured, never a
 * hand-drawn svg in a page. Each part is drawn twice, the paper file and the night file, and the
 * theme shows one (`.lk-fam` in src/styles/land.css): graphite and grass-volt on paper, chalk and
 * volt on night; `ink` pins one. Arabic (`locale="ar"`) uses the mirrored lockups of `svg/ar/`
 * (wording for the Arabic reviewer). A chip ("Beta", "Coming") sits outside the lockup, never
 * inside it.
 *
 * Words come from the caller: `label` is the accessible name ("Pay by Academorix",
 * `siteSettings.land.family`); without one the artwork is decorative (the name is written beside
 * it).
 */
import { cn } from "@heroui/styles";

import type { Locale } from "@/src/functions/i18n/locale.function";

import { FAMILY_FILES } from "./family-files";

export const FAMILY_PRODUCTS = [
  "pay",
  "studio",
  "sites",
  "shop",
  "showcase",
  "oversight",
  "planner",
  "community",
  "desk",
  "video",
] as const;
export type FamilyProduct = (typeof FAMILY_PRODUCTS)[number];
export type FamilyForm = "horizontal" | "stacked" | "compact";
/** `paper` the light file, `night` the dark file; `auto` follows the theme. */
export type FamilyInk = "auto" | "paper" | "night";

const BASE = "/brand/family";
/** The product word's cap height in the files' units (every lockup is drawn at H = 40). */
const CAP = 40;

function Art({
  file,
  width,
  height,
  ink,
  label,
  className,
}: {
  /** File name without the theme suffix and extension, e.g. `lockup-pay-horizontal`. */
  file: string;
  width: number;
  height: number;
  ink: FamilyInk;
  label?: string;
  className?: string;
}) {
  const img = (theme: "light" | "dark") => {
    const name = `${file}-${theme}`;
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        key={theme}
        alt=""
        className={theme === "light" ? "ink-paper" : "ink-night"}
        decoding="async"
        draggable={false}
        height={Math.round(height)}
        src={`${BASE}/${name}.svg`}
        width={Math.round(width)}
      />
    );
  };
  return (
    <span
      aria-hidden={label ? undefined : true}
      aria-label={label}
      className={cn("lk-fam", ink !== "auto" && `is-${ink}`, className)}
      role={label ? "img" : undefined}
      style={{ width: `${width}px`, height: `${height}px` }}
    >
      {ink === "night" ? null : img("light")}
      {ink === "paper" ? null : img("dark")}
    </span>
  );
}

const sizeOf = (key: string): readonly [number, number] => FAMILY_FILES[key] ?? [CAP, CAP];

/**
 * A product's lockup. `size` is the cap height of the product word in px (smallest: 16 one line,
 * 20 stacked, 14 compact); the box is reserved from the file's own size.
 */
export function FamilyLockup({
  product,
  form = "horizontal",
  size = 16,
  ink = "auto",
  locale,
  label,
  className,
}: {
  product: FamilyProduct;
  form?: FamilyForm;
  size?: number;
  ink?: FamilyInk;
  locale?: Locale;
  label?: string;
  className?: string;
}) {
  const file = locale === "ar" ? `ar/lockup-${product}-${form}-ar` : `lockup-${product}-${form}`;
  const [w, h] = sizeOf(`${file}-light`);
  const k = size / CAP;
  return (
    <Art
      className={cn("lk-fam-lockup", className)}
      file={file}
      height={h * k}
      ink={ink}
      label={label}
      width={w * k}
    />
  );
}

/** A product's glyph alone (`size` in px; 16 smallest). Exactly 16 or 32 px use the 16-grid file. */
export function FamilyGlyph({
  product,
  size = 24,
  ink = "auto",
  label,
  className,
}: {
  product: FamilyProduct;
  size?: number;
  ink?: FamilyInk;
  label?: string;
  className?: string;
}) {
  const file = size === 16 || size === 32 ? `glyph-${product}-16` : `glyph-${product}`;
  return (
    <Art
      className={cn("lk-fam-glyph", className)}
      file={file}
      height={size}
      ink={ink}
      label={label}
      width={size}
    />
  );
}

/**
 * The signature "by Academorix" (`compact`: "by" and the A). `size` is the name's cap height in px
 * (8 smallest; the compact form's A 10 px tall).
 */
export function Signature({
  compact,
  size = 12,
  ink = "auto",
  locale,
  label,
  className,
}: {
  compact?: boolean;
  size?: number;
  ink?: FamilyInk;
  locale?: Locale;
  label?: string;
  className?: string;
}) {
  const stem = compact ? "signature-compact" : "signature";
  const file = locale === "ar" ? `ar/${stem}-ar` : stem;
  const [w, h] = sizeOf(`${file}-light`);
  // The files draw the name's cap height at about 40 units and the compact form's A about 62 tall.
  const k = size / (compact ? 62 : CAP);
  return (
    <Art
      className={cn("lk-fam-sig", className)}
      file={file}
      height={h * k}
      ink={ink}
      label={label}
      width={w * k}
    />
  );
}

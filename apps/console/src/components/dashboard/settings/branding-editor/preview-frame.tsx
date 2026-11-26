import { PRESET_GROUPS, TOKEN_GROUPS, TOKEN_NAMES, type ThemeOutput } from "@academorix/theming";
import { clsx } from "clsx";
import type { CSSProperties, ReactNode } from "react";

import { BrandLogo } from "@/components/appearance/brand-logo";
import { useI18n } from "@/lib/i18n";

/*
 * Shared parts of the Branding live preview (spec 043, 7.2). Each sample re-declares every token
 * variable on its own root (plus `.light` / `.dark`), so it renders the draft whatever the console
 * itself is painted with, using the same token classes the real screens use. Samples follow the
 * interface direction (10.2).
 */

export type PreviewMode = "light" | "dark";

/**
 * Every variable for a mode — baseline included, so the preview never inherits :root.
 *
 * Corners: the console and Ops draw them by role from css/roles.css, so a console-looking sample
 * inherits the roles and writes none. Only a sample of the mobile app (`appCorners`) still writes
 * the academy's stored corner step, because the app reads it (the console no longer does).
 * The field fill is the card's own colour here too, as in roles.css: it follows this frame's
 * `--surface`, not the console's.
 */
export function frameVars(
  output: ThemeOutput,
  mode: PreviewMode,
  appCorners = false,
): CSSProperties {
  const vars: Record<string, string> = {};
  for (const n of TOKEN_NAMES) vars[`--${n}`] = output[mode][n];
  vars["--field-background"] = "var(--surface)";
  if (appCorners) {
    vars["--radius"] = output.radius.radius;
    vars["--field-radius"] = output.radius.fieldRadius;
  }
  vars["--font-sans"] = output.fonts.sans;
  vars["--font-display"] = output.fonts.display;
  vars["--font-arabic"] = output.fonts.arabic;
  vars["--font-arabic-display"] = output.fonts.arabicDisplay;
  return vars as CSSProperties;
}

/**
 * The academy's own accent surfaces for the preview's controls (its tabs and light / dark
 * switch), in the console's mode: whatever a person's colour preset paints elsewhere, the brand
 * preview shows the academy's colours (ACA-2372). Exactly the groups a preset may change, plus
 * the selected segment thumb.
 */
export function academyAccentVars(output: ThemeOutput, mode: PreviewMode): CSSProperties {
  const vars: Record<string, string> = {};
  for (const g of PRESET_GROUPS) for (const n of TOKEN_GROUPS[g]) vars[`--${n}`] = output[mode][n];
  vars["--segment"] = output[mode].segment;
  vars["--segment-foreground"] = output[mode]["segment-foreground"];
  return vars as CSSProperties;
}

export function Frame({
  output,
  mode,
  label,
  className,
  appCorners = false,
  children,
}: {
  output: ThemeOutput;
  mode: PreviewMode;
  /** A sample of the mobile app: draws the academy's stored corner step (the app reads it). */
  appCorners?: boolean;
  /** Visible caption above the sample; omit when the tab already names it. */
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  const { locale } = useI18n();
  const rtl = locale === "ar" || locale === "ar-XB";
  return (
    <figure className="m-0 space-y-1.5">
      {label ? <figcaption className="type-caption text-muted">{label}</figcaption> : null}
      <div
        className={clsx(
          mode,
          "overflow-hidden border border-border bg-background font-sans text-foreground",
          className,
        )}
        dir={rtl ? "rtl" : "ltr"}
        style={{
          ...frameVars(output, mode, appCorners),
          borderRadius: appCorners ? "calc(var(--radius) * 2)" : "var(--radius-surface-size)",
        }}
      >
        {children}
      </div>
    </figure>
  );
}

/** A status chip: a pill. Status is never colour alone (3.5): a glyph and a word ride along. */
export function Chip({ tone, children }: { tone: "success" | "danger"; children: ReactNode }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold",
        tone === "success"
          ? "bg-success-soft text-success-soft-foreground"
          : "bg-danger-soft text-danger-soft-foreground",
      )}
      style={{ borderRadius: "var(--radius-pill)" }}
    >
      <span aria-hidden>{tone === "success" ? "✓" : "!"}</span>
      {children}
    </span>
  );
}

/** The academy crest: its logo for the mode (on its tile), else the initials on the accent. */
export function Crest({
  output,
  mode,
  academyName,
  size,
}: {
  output: ThemeOutput;
  mode: PreviewMode;
  academyName: string;
  size: number;
}) {
  const initials = academyName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <BrandLogo
      fallback={
        <span
          aria-hidden
          className="grid place-items-center bg-accent font-display font-black text-accent-foreground italic"
          style={{
            width: size,
            height: size,
            borderRadius: "var(--radius)",
            fontSize: size * 0.42,
          }}
        >
          {initials}
        </span>
      }
      logo={output.logo}
      mode={mode}
      size={size}
    />
  );
}

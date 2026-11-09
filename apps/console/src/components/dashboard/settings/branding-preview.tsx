import { baselineTokens, TOKEN_NAMES, type ThemeOutput } from "@academorix/theming";
import { toEmailPalette } from "@academorix/theming/email";
import { clsx } from "clsx";
import type { CSSProperties, ReactNode } from "react";

import { BrandLogo } from "@/components/appearance/brand-logo";
import { useI18n } from "@/lib/i18n";

/*
 * The Branding page's Live Preview (spec 043, 7.2): a console frame, a phone frame and an
 * email frame drawn from the UNSAVED theme. Each frame re-declares every token variable on its
 * own root (plus `.light` / `.dark`), so it renders the draft whatever the console itself is
 * painted with, using the same token classes the real screens use. Frames follow the
 * interface direction (10.2).
 */

/** Every variable for a mode — baseline included, so the preview never inherits :root. */
export function frameVars(output: ThemeOutput, mode: "light" | "dark"): CSSProperties {
  const vars: Record<string, string> = {};
  for (const n of TOKEN_NAMES) vars[`--${n}`] = output[mode][n];
  vars["--radius"] = output.radius.radius;
  vars["--field-radius"] = output.radius.fieldRadius;
  vars["--font-sans"] = output.fonts.sans;
  vars["--font-display"] = output.fonts.display;
  vars["--font-arabic"] = output.fonts.arabic;
  vars["--font-arabic-display"] = output.fonts.arabicDisplay;
  return vars as CSSProperties;
}

function Frame({
  output,
  mode,
  label,
  className,
  children,
}: {
  output: ThemeOutput;
  mode: "light" | "dark";
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const { locale } = useI18n();
  const rtl = locale === "ar" || locale === "ar-XB";
  return (
    <figure className="m-0 space-y-1.5">
      <figcaption className="type-caption text-muted">{label}</figcaption>
      <div
        className={clsx(
          mode,
          "overflow-hidden border border-border bg-background font-sans text-foreground",
          className,
        )}
        dir={rtl ? "rtl" : "ltr"}
        style={{ ...frameVars(output, mode), borderRadius: "calc(var(--radius) * 2)" }}
      >
        {children}
      </div>
    </figure>
  );
}

function Chip({ tone, children }: { tone: "success" | "danger"; children: ReactNode }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold",
        tone === "success"
          ? "bg-success-soft text-success-soft-foreground"
          : "bg-danger-soft text-danger-soft-foreground",
      )}
      style={{ borderRadius: "var(--radius)" }}
    >
      {/* Status is never colour alone (3.5): a glyph rides along. */}
      <span aria-hidden>{tone === "success" ? "✓" : "!"}</span>
      {children}
    </span>
  );
}

export function BrandingPreview({
  output,
  mode,
  academyName,
}: {
  output: ThemeOutput;
  mode: "light" | "dark";
  academyName: string;
}) {
  const { t } = useI18n();
  const initials = academyName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  const crest = (size: number) => (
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
  const rows = [
    { team: t("theming.branding.preview.team"), paid: true },
    { team: t("theming.branding.preview.team"), paid: false },
  ];
  const palette = toEmailPalette(output, baselineTokens("dark").background);

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_auto]">
      <Frame label={t("theming.branding.preview.console")} mode={mode} output={output}>
        <div className="flex min-h-[220px]">
          <aside className="hidden w-32 shrink-0 flex-col gap-2 border-e border-separator bg-surface p-2 sm:flex">
            <div className="flex items-center gap-1.5">
              {crest(20)}
              <span className="truncate text-[11px] font-semibold">{academyName}</span>
            </div>
            {[1, 2, 3].map((i) => (
              <span
                key={i}
                className={clsx(
                  "h-5 px-1.5 text-[10px] leading-5",
                  i === 1 ? "bg-accent-soft text-accent-soft-foreground" : "text-muted",
                )}
                style={{ borderRadius: "var(--radius)" }}
              >
                {i === 1 ? t("theming.branding.preview.sessions") : "·····"}
              </span>
            ))}
          </aside>
          <div className="flex-1 space-y-2 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display type-small font-black uppercase italic">
                {t("theming.branding.preview.sessions")}
              </span>
              <span
                className="bg-accent px-2 py-1 text-[10px] font-semibold text-accent-foreground"
                style={{ borderRadius: "var(--radius)" }}
              >
                {t("theming.branding.preview.action")}
              </span>
            </div>
            <div
              className="border border-field-border bg-field-background px-2 py-1 text-[10px] text-field-placeholder"
              style={{ borderRadius: "var(--field-radius)" }}
            >
              {t("theming.branding.preview.search")}
            </div>
            <div
              className="divide-y divide-separator border border-border bg-surface"
              style={{ borderRadius: "calc(var(--radius) * 1.5)" }}
            >
              {rows.map((r, i) => (
                <div key={i} className="flex items-center justify-between gap-2 px-2 py-1.5">
                  <span className="min-w-0">
                    <span className="block truncate text-[11px] font-semibold">{r.team}</span>
                    <span className="block text-[10px] text-muted">
                      {t("theming.branding.preview.time")}
                    </span>
                  </span>
                  <Chip tone={r.paid ? "success" : "danger"}>
                    {r.paid
                      ? t("theming.branding.preview.paid")
                      : t("theming.branding.preview.overdue")}
                  </Chip>
                </div>
              ))}
            </div>
            <span className="text-[10px] text-link underline">
              {t("theming.branding.preview.emailLink")}
            </span>
          </div>
        </div>
      </Frame>

      <Frame
        className="mx-auto w-[195px]"
        label={t("theming.branding.preview.phone")}
        mode={mode}
        output={output}
      >
        {/* A 390 × 844 phone at half scale. */}
        <div className="flex h-[422px] flex-col">
          <div className="flex items-center gap-1.5 px-3 pt-6 pb-2">
            {crest(18)}
            <span className="truncate text-[10px] font-semibold">{academyName}</span>
          </div>
          <div className="flex-1 space-y-2 px-3">
            <span className="font-display type-body font-black uppercase italic">
              {t("theming.branding.preview.sessions")}
            </span>
            <div
              className="space-y-1 border border-border bg-surface p-2"
              style={{
                borderRadius: "calc(var(--radius) * 1.5)",
                borderInlineStart: "3px solid var(--keyline)",
              }}
            >
              <span className="block text-[11px] font-semibold">
                {t("theming.branding.preview.team")}
              </span>
              <span className="block text-[10px] text-muted">
                {t("theming.branding.preview.time")}
              </span>
              <Chip tone="success">{t("theming.branding.preview.paid")}</Chip>
            </div>
            <span
              className="block bg-accent py-1.5 text-center text-[11px] font-semibold text-accent-foreground"
              style={{ borderRadius: "var(--radius)" }}
            >
              {t("theming.branding.preview.action")}
            </span>
          </div>
          <div className="flex justify-around border-t border-separator bg-surface py-2">
            {[0, 1, 2, 3].map((i) => (
              <span
                key={i}
                aria-hidden
                className={clsx("size-2.5 rounded-full", i === 0 ? "bg-accent" : "bg-default")}
              />
            ))}
          </div>
        </div>
      </Frame>

      <div className="lg:col-span-2">
        <Frame label={t("theming.branding.preview.email")} mode="light" output={output}>
          {/* Emails are light-only (docs/EMAILS.md); band + keyline from the email palette. */}
          <div className="bg-background p-3 font-sans">
            <div className="mx-auto max-w-[420px] overflow-hidden rounded-md bg-surface">
              <div
                className="flex items-center gap-2 px-4 py-3"
                style={{
                  background: palette?.band ?? "var(--foreground)",
                  borderBottom: `3px solid ${palette?.keyline ?? "var(--accent)"}`,
                  color: palette?.bandForeground ?? "var(--background)",
                }}
              >
                {crest(22)}
                <span className="type-small font-bold">{academyName}</span>
              </div>
              <div className="space-y-1.5 px-4 py-3 text-foreground">
                <p className="m-0 type-small font-bold">
                  {t("theming.branding.preview.emailHeading")}
                </p>
                <p className="m-0 type-caption">{t("theming.branding.preview.emailBody")}</p>
                <span
                  className="type-caption underline"
                  style={{ color: palette?.link ?? "var(--link)" }}
                >
                  {t("theming.branding.preview.emailLink")}
                </span>
              </div>
              <div className="border-t border-separator px-4 py-2 text-[10px] text-muted">
                {t("theming.poweredBy")}{" "}
                <strong className="font-display uppercase italic">Academorix</strong>
              </div>
            </div>
          </div>
        </Frame>
      </div>
    </div>
  );
}

import { useTenantContext } from "@academorix/api/react";
import { baselineTokens, previewTheme, type ThemeOutput } from "@academorix/theming";
import { toEmailPalette } from "@academorix/theming/email";
import { useTenant } from "@academorix/tenancy";
import { Eye } from "@gravity-ui/icons";
import { useDeferredValue, useMemo, useState, type ReactNode } from "react";

import { EmailSample } from "@/components/dashboard/settings/branding-editor/email-sample";
import {
  CoachSample,
  ParentSample,
} from "@/components/dashboard/settings/branding-editor/phone-samples";
import {
  Crest,
  Frame,
  type PreviewMode,
} from "@/components/dashboard/settings/branding-editor/preview-frame";
import {
  useSampleWords,
  type SampleWords,
} from "@/components/dashboard/settings/branding-editor/sample-words";
import { StatusChip } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";
import { usePriceText } from "@/functions/price.function";
import { useTheme } from "@/components/theme/theme";
import { THEME_DEFS } from "@/functions/theme-defs.function";

import { useBrandDraft } from "./brand-draft";
import type { SurfaceProps } from "./slot-types";
import { EditorSegment } from "./editor-bits";

/*
 * The preview switcher's other surfaces (plan sites-builder-2026-11-12 §7.4; ui.md §5d "Preview
 * switcher"): the Mobile app, an Email and an Invoice drawn from the brand as STAGED in the
 * editor, so a brand change shows everywhere it will land before Publish. They reuse Settings →
 * Branding's samples; the invoice is an HTML sample of the PDF's frame (band, keyline, totals),
 * not the PDF itself. Each is labelled "Sample": the words and amounts are made up, never an
 * academy's records or a person.
 */

/** The staged brand computed for painting (deferred, so typing a colour stays smooth). */
export function useStagedTheme(mode?: PreviewMode): {
  output: ThemeOutput | null;
  mode: PreviewMode;
} {
  const b = useBrandDraft();
  const { resolvedTheme } = useTheme();
  const m: PreviewMode = mode ?? (resolvedTheme === "dark" ? "dark" : "light");
  const input = useDeferredValue(b?.value ?? null);
  const output = useMemo(
    () =>
      input
        ? previewTheme(input, { mode: m, preset: "academy", textSize: "md" }, THEME_DEFS)
        : null,
    [input, m],
  );
  return { output, mode: m };
}

/** The academy's name for the samples (its own, never typed here). */
function useAcademyName() {
  const t = useT();
  const { tenant } = useTenant();
  return tenant?.name || t("console.onb.branding.yourAcademy");
}

/** A sample's frame: the "Sample" chip and one line on what it is, then the sample. */
function SampleShell({
  title,
  controls,
  children,
}: {
  title: string;
  controls?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <section aria-label={title} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-1">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="type-body font-semibold!">{title}</h2>
        <StatusChip icon={Eye} label={t("console.website.sample.chip")} tone="default" />
        <span className="flex-1" />
        {controls}
      </div>
      <p className="type-small text-muted">{t("console.website.sample.why")}</p>
      <div className="mx-auto w-full max-w-[640px]">{children}</div>
    </section>
  );
}

/** Light / dark for the app sample only (emails and invoices are light). */
function ModeSwitch({
  value,
  onChange,
}: {
  value: PreviewMode;
  onChange: (m: PreviewMode) => void;
}) {
  const t = useT();
  return (
    <EditorSegment<PreviewMode>
      ariaLabel={t("theming.branding.preview.mode")}
      options={[
        { id: "light", label: t("theming.mode.light") },
        { id: "dark", label: t("theming.mode.dark") },
      ]}
      value={value}
      onChange={onChange}
    />
  );
}

export function AppSurface(_: SurfaceProps) {
  const t = useT();
  const { resolvedTheme } = useTheme();
  const [mode, setMode] = useState<PreviewMode>(resolvedTheme === "dark" ? "dark" : "light");
  const { output } = useStagedTheme(mode);
  const words = useSampleWords();
  const name = useAcademyName();
  return (
    <SampleShell
      controls={<ModeSwitch value={mode} onChange={setMode} />}
      title={t("console.website.surface.app")}
    >
      {output ? (
        <div className="flex flex-wrap justify-center gap-4">
          <ParentSample academyName={name} mode={mode} output={output} words={words} />
          <CoachSample academyName={name} mode={mode} output={output} words={words} />
        </div>
      ) : null}
    </SampleShell>
  );
}

export function EmailSurface(_: SurfaceProps) {
  const t = useT();
  const { output } = useStagedTheme("light");
  const words = useSampleWords();
  const name = useAcademyName();
  return (
    <SampleShell title={t("console.website.surface.email")}>
      {output ? <EmailSample academyName={name} output={output} words={words} /> : null}
    </SampleShell>
  );
}

export function InvoiceSurface(_: SurfaceProps) {
  const t = useT();
  const { output } = useStagedTheme("light");
  const words = useSampleWords();
  const name = useAcademyName();
  return (
    <SampleShell title={t("console.website.surface.invoice")}>
      {output ? <InvoiceSample academyName={name} output={output} words={words} /> : null}
    </SampleShell>
  );
}

/** Made-up amounts in integer minor units: a monthly fee and a kit item. */
const SAMPLE_LINES = [
  { key: "membership", amountMinor: 45_000 },
  { key: "kit", amountMinor: 12_000 },
] as const;

/**
 * The invoice, mirroring the PDF's frame: a band in the academy's colour with its crest and name,
 * the invoice heading, who it is for (a sample family, never a person), the lines with a keyline,
 * the total and the pay button. Colours come from the same palette emails get. No HTML table:
 * the lines are a list, read in order.
 */
export function InvoiceSample({
  output,
  academyName,
  words,
}: {
  output: ThemeOutput;
  academyName: string;
  words: SampleWords;
}) {
  const t = useT();
  const price = usePriceText();
  const currency = useTenantContext().data?.tenant.reportingCurrency;
  const night = baselineTokens("dark");
  const palette = toEmailPalette(output, night.background);
  const band = palette?.band ?? night.background;
  const bandText = palette?.bandForeground ?? night.foreground;
  const button = palette?.accent ?? "var(--accent)";
  const buttonText = palette?.accentForeground ?? "var(--accent-foreground)";
  const money = (amountMinor: number) => (currency ? price({ amountMinor, currency }) : "");
  const total = SAMPLE_LINES.reduce((sum, l) => sum + l.amountMinor, 0);
  return (
    <Frame mode="light" output={output}>
      <div className="bg-background px-3 pt-4 pb-3 font-sans">
        <div className="mx-auto max-w-[420px] overflow-hidden rounded-surface border border-border bg-surface">
          <div
            className="flex items-center gap-2.5 px-4 py-4"
            style={{ background: band, color: bandText }}
          >
            <Crest academyName={academyName} mode="light" output={output} size={34} />
            <span className="min-w-0 truncate type-small font-bold!">{academyName}</span>
            <span className="ms-auto type-small font-semibold! uppercase">
              {t("console.website.sample.invoice.title")}
            </span>
          </div>
          <div className="grid gap-3 px-4 py-4">
            <div className="flex flex-wrap justify-between gap-2 type-caption">
              <span>
                <span className="block text-muted">
                  {t("console.website.sample.invoice.billTo")}
                </span>
                <span className="font-semibold">{t("console.website.sample.invoice.family")}</span>
              </span>
              <span className="text-end">
                <span className="block text-muted">
                  {t("console.website.sample.invoice.number")}
                </span>
                <span className="font-semibold tabular-nums">0042</span>
              </span>
            </div>
            <ul
              className="grid gap-1.5 ps-3 type-caption"
              style={{ borderInlineStart: "3px solid var(--keyline)" }}
            >
              {SAMPLE_LINES.map((l) => (
                <li key={l.key} className="flex justify-between gap-3">
                  <span>
                    {t.dynamic(`console.website.sample.invoice.line.${l.key}`, l.key, {
                      team: words.team,
                    })}
                  </span>
                  <span className="tabular-nums">{money(l.amountMinor)}</span>
                </li>
              ))}
            </ul>
            <div className="flex justify-between gap-3 border-t border-separator pt-2 type-small font-bold!">
              <span>{t("console.website.sample.invoice.total")}</span>
              <span className="tabular-nums">{money(total)}</span>
            </div>
            <span
              className="justify-self-start rounded-surface px-4 py-2 type-caption font-semibold!"
              style={{ background: button, color: buttonText }}
            >
              {t("console.website.sample.invoice.pay")}
            </span>
          </div>
          <div className="border-t border-separator px-4 py-2.5 type-caption text-muted">
            {t("theming.branding.preview.email.sentFor", { academy: academyName })}{" "}
            <strong className="font-display uppercase italic">Academorix</strong>
          </div>
        </div>
      </div>
    </Frame>
  );
}

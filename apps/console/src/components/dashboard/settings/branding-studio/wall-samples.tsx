import { baselineTokens, type ThemeOutput } from "@academorix/theming";
import { toEmailPalette } from "@academorix/theming/email";
import { Check } from "@gravity-ui/icons";
import type { CSSProperties } from "react";

import { Wordmark } from "@academorix/web-ui";
import { useI18n } from "@/lib/i18n";

import { Crest, Frame, type PreviewMode } from "../branding-editor/preview-frame";
import type { SampleWords } from "../branding-editor/sample-words";

/*
 * The preview wall's own samples (ACA-2644, board BrandPreview): the sign-in page and the kiosk
 * check-in, beside the console, email, invoice and family app samples the editor already draws.
 * Each paints the UNSAVED draft from `output` through the token classes the real screens use; the
 * band behind the academy's name is the colour emails and invoices get (`toEmailPalette`). Static
 * pictures of a screen: nothing in them can be pressed.
 */

/** The band behind the academy's name, as emails, invoices and the sign-in page draw it. */
function useBand(output: ThemeOutput): { background: string; color: string } {
  const night = baselineTokens("dark");
  const palette = toEmailPalette(output, night.background);
  return {
    background: palette?.band ?? night.background,
    color: palette?.bandForeground ?? night.foreground,
  };
}

/** "Powered by Academorix" on the surface the theme keeps for it, in the Academorix colours. */
export function SamplePoweredBy({ output, mode }: { output: ThemeOutput; mode: PreviewMode }) {
  const { t } = useI18n();
  const p = output.poweredBy[mode];
  const style: CSSProperties = { background: p.background, color: p.foreground };
  // The mark inside the wordmark keeps the Academorix colour, whatever the academy chose.
  Object.assign(style, { "--mark": p.mark, "--foreground": p.foreground });
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-surface px-2 py-1 type-caption"
      style={style}
    >
      <span>{t("theming.poweredBy")}</span>
      <Wordmark className="h-3 type-caption" />
    </span>
  );
}

/** The sign-in page: the academy's band with its crest and line, the form with Continue. */
export function SignInSample({
  output,
  mode,
  academyName,
}: {
  output: ThemeOutput;
  mode: PreviewMode;
  academyName: string;
}) {
  const { t } = useI18n();
  const band = useBand(output);
  return (
    <Frame mode={mode} output={output}>
      <div className="grid min-h-[260px] grid-cols-[2fr_3fr]">
        <div className="flex flex-col gap-3 p-3" style={band}>
          <Crest academyName={academyName} mode={mode} output={output} size={28} />
          <span className="type-caption font-semibold">{academyName}</span>
          <span className="mt-auto font-display type-small leading-tight font-black uppercase italic">
            {t("console.brand.studio.wall.signIn.line")}
          </span>
          <SamplePoweredBy mode={mode} output={output} />
        </div>
        <div className="flex flex-col justify-center gap-2 bg-surface p-3">
          <span className="type-small font-semibold">
            {t("console.brand.studio.wall.signIn.title")}
          </span>
          <span className="type-caption text-muted">
            {t("console.brand.studio.wall.signIn.to", { academy: academyName })}
          </span>
          <span className="type-caption font-semibold">
            {t("console.brand.studio.wall.signIn.email")}
          </span>
          <span
            className="border border-field-border bg-field-background px-2 py-1 type-caption text-field-placeholder"
            style={{ borderRadius: "var(--field-radius)" }}
          >
            {t("console.brand.studio.wall.signIn.placeholder")}
          </span>
          <span
            className="bg-accent py-1.5 text-center type-caption font-semibold text-accent-foreground"
            style={{ borderRadius: "var(--radius)" }}
          >
            {t("console.brand.studio.wall.signIn.continue")}
          </span>
          <span className="text-center type-caption text-muted">
            {t("console.brand.studio.wall.signIn.or")}
          </span>
          <span
            className="border border-border py-1.5 text-center type-caption font-semibold"
            style={{ borderRadius: "var(--radius)" }}
          >
            {t("console.brand.studio.wall.signIn.passkey")}
          </span>
        </div>
      </div>
    </Frame>
  );
}

const KIOSK_PEOPLE: readonly { key: "one" | "two" | "three" | "four"; in: boolean }[] = [
  { key: "one", in: true },
  { key: "two", in: false },
  { key: "three", in: true },
  { key: "four", in: false },
];

/** The kiosk check-in on a tablet at reception: the band, the group, first names, check in. */
export function KioskSample({
  output,
  mode,
  academyName,
  words,
}: {
  output: ThemeOutput;
  mode: PreviewMode;
  academyName: string;
  words: SampleWords;
}) {
  const { t } = useI18n();
  const band = useBand(output);
  return (
    <Frame mode={mode} output={output}>
      <div className="flex min-h-[260px] flex-col">
        <div className="flex items-center gap-2 px-3 py-2.5" style={band}>
          <Crest academyName={academyName} mode={mode} output={output} size={24} />
          <span className="min-w-0 flex-1">
            <span className="block truncate type-caption font-semibold">{academyName}</span>
            <span className="block type-caption opacity-80">
              {t("console.brand.studio.wall.kiosk.checkIn")}
            </span>
          </span>
          <span className="font-display type-body font-black tabular-nums italic" dir="ltr">
            16:42
          </span>
        </div>
        <div className="flex flex-1 flex-col gap-2 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-display type-small font-black uppercase italic">
              {t("console.brand.studio.wall.kiosk.find")}
            </span>
            <span
              className="bg-accent-soft px-1.5 py-0.5 type-caption font-semibold text-accent-soft-foreground"
              style={{ borderRadius: "var(--radius)" }}
            >
              {words.team}
            </span>
          </div>
          <ul className="grid grid-cols-2 gap-1.5">
            {KIOSK_PEOPLE.map((p) => (
              <li
                key={p.key}
                className="flex items-center justify-between gap-1.5 border border-border bg-surface px-2 py-1.5"
                style={{ borderRadius: "var(--radius)" }}
              >
                <span className="truncate type-caption font-semibold">
                  {t(`console.brand.studio.wall.kiosk.person.${p.key}`)}
                </span>
                {p.in ? (
                  <span
                    className="inline-flex items-center gap-0.5 bg-success-soft px-1.5 py-0.5 type-caption font-semibold text-success-soft-foreground"
                    style={{ borderRadius: "var(--radius-pill)" }}
                  >
                    <Check aria-hidden className="size-2.5" />
                    {t("console.brand.studio.wall.kiosk.in")}
                  </span>
                ) : (
                  <span
                    className="bg-default px-1.5 py-0.5 type-caption font-semibold text-default-foreground"
                    style={{ borderRadius: "var(--radius)" }}
                  >
                    {t("console.brand.studio.wall.kiosk.checkInButton")}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <span
            className="border border-border py-1.5 text-center type-caption font-semibold"
            style={{ borderRadius: "var(--radius)" }}
          >
            {t("console.brand.studio.wall.kiosk.notListed")}
          </span>
          <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
            <span className="type-caption text-muted">
              {t("console.brand.studio.wall.kiosk.firstNames")}
            </span>
            <SamplePoweredBy mode={mode} output={output} />
          </div>
        </div>
      </div>
    </Frame>
  );
}

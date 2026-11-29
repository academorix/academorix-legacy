import { baselineTokens, type ThemeOutput } from "@academorix/theming";
import { toEmailPalette } from "@academorix/theming/email";

import { useI18n } from "@/components/i18n/i18n";

import { Crest, Frame } from "./preview-frame";
import type { SampleWords } from "./sample-words";

/*
 * The academy's email, mirroring the frame in `@academorix/emails` (`components/layout.tsx`): a hero
 * band in the academy's colour with its crest and name, slanted bars at the end edge, a card that
 * rises into the band with a kicker pill, a heading, the copy and one action button, and the
 * signature "Sent for <academy> by ACADEMORIX". Colours come from `toEmailPalette` (the same hex
 * palette the real email gets). Emails are drawn in the light scheme.
 */
const BAR_DROPS = [14, 0, 20, 6] as const;

export function EmailSample({
  output,
  academyName,
  words,
}: {
  output: ThemeOutput;
  academyName: string;
  words: SampleWords;
}) {
  const { t } = useI18n();
  const night = baselineTokens("dark");
  const palette = toEmailPalette(output, night.background);
  const band = palette?.band ?? night.background;
  const bandText = palette?.bandForeground ?? night.foreground;
  const button = palette?.accent ?? "var(--accent)";
  const buttonText = palette?.accentForeground ?? "var(--accent-foreground)";
  return (
    <Frame mode="light" output={output}>
      <div className="bg-background px-3 pt-4 pb-3 font-sans">
        <div className="mx-auto max-w-[400px]">
          <div
            className="relative flex items-center gap-2.5 overflow-hidden rounded-t-2xl px-4 pt-4 pb-9"
            style={{ background: band, color: bandText }}
          >
            <Crest academyName={academyName} mode="light" output={output} size={34} />
            <span className="min-w-0 truncate type-small font-bold">{academyName}</span>
            <span aria-hidden className="ms-auto flex items-start gap-1">
              {BAR_DROPS.map((drop, i) => (
                <span
                  key={i}
                  className="block h-8 w-2 -skew-x-12 bg-current opacity-20"
                  style={{ marginTop: drop / 2 }}
                />
              ))}
            </span>
          </div>
          <div className="-mt-6 rounded-t-2xl border border-b-0 border-border bg-surface px-4 pt-4">
            <span
              className="mb-2 inline-block rounded-full px-2.5 py-0.5 text-[10px] font-semibold"
              style={{
                background: "color-mix(in oklab, " + button + " 18%, var(--surface))",
                color: palette?.link ?? "var(--link)",
              }}
            >
              {t("theming.branding.preview.email.kicker")}
            </span>
            <p className="m-0 type-small font-bold">{t("theming.branding.preview.emailHeading")}</p>
            <p className="mt-1.5 mb-0 type-caption">
              {t("theming.branding.preview.email.body", {
                training: words.training,
                venue: words.venue,
              })}
            </p>
            <span
              className="mt-3 mb-4 inline-block rounded-lg px-4 py-2 type-caption font-semibold"
              style={{ background: button, color: buttonText }}
            >
              {t("theming.branding.preview.emailLink")}
            </span>
          </div>
          <div className="rounded-b-2xl border border-t-0 border-border bg-surface px-4 py-2.5 text-[10px] text-muted">
            {t("theming.branding.preview.email.sentFor", { academy: academyName })}{" "}
            <strong className="font-display uppercase italic">Academorix</strong>
          </div>
        </div>
      </div>
    </Frame>
  );
}

import type { ThemeOutput } from "@academorix/theming";
import { ACADEMORIX_LOCALES, type AcademorixMessageKey } from "@academorix/i18n/definitions";
import { ArrowLeft, Eye } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useId, useState, type ReactNode } from "react";

import { StatusChip } from "@/components/platform";
import { InvoiceSample } from "@/components/website/samples";
import { SampleLocale, useI18n } from "@/lib/i18n";

import { ViewSegment } from "../../layout/view-segment";
import { ConsoleSample } from "../branding-editor/console-sample";
import { EmailSample } from "../branding-editor/email-sample";
import { ParentSample } from "../branding-editor/phone-samples";
import type { PreviewMode } from "../branding-editor/preview-frame";
import { useSampleWords } from "../branding-editor/sample-words";
import { KioskSample, SignInSample } from "./wall-samples";

/*
 * The preview wall (ACA-2644, board BrandPreview): the UNSAVED brand on the six places families and
 * staff see it, full width in the Branding page's Preview tab. Two segments choose the view of the
 * same samples: the language (English or Arabic, each named in its own script; the samples, and
 * only the samples, speak it and take its direction) and the mode (light or dark; emails and print
 * stay light, as they really are). The panels' names stay in the console's language. Saving stays
 * in the page's save bar; "Back to branding" returns to the form.
 */

type WallLanguage = "en" | "ar";
const LANGUAGES: readonly WallLanguage[] = ["en", "ar"];
type WallPlace = "console" | "signIn" | "email" | "invoice" | "family" | "kiosk";

const PLACES: readonly {
  id: WallPlace;
  title: AcademorixMessageKey;
  caption: AcademorixMessageKey;
}[] = [
  {
    id: "console",
    title: "console.brand.r128.wall.console",
    caption: "console.brand.studio.wall.console.caption",
  },
  {
    id: "signIn",
    title: "console.brand.studio.wall.signIn.name",
    caption: "console.brand.studio.wall.signIn.caption",
  },
  {
    id: "email",
    title: "console.brand.studio.wall.email.name",
    caption: "console.brand.studio.wall.email.caption",
  },
  {
    id: "invoice",
    title: "console.brand.studio.wall.invoice.name",
    caption: "console.brand.studio.wall.invoice.caption",
  },
  {
    id: "family",
    title: "console.brand.studio.wall.family.name",
    caption: "console.brand.studio.wall.family.caption",
  },
  {
    id: "kiosk",
    title: "console.brand.studio.wall.kiosk.name",
    caption: "console.brand.studio.wall.kiosk.caption",
  },
];

function Panel({
  title,
  caption,
  children,
}: {
  title: string;
  caption: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h3 className="type-small font-semibold" id={id}>
          {title}
        </h3>
        <span className="type-caption text-muted">{caption}</span>
      </div>
      <div className="min-w-0 flex-1 rounded-surface border border-separator bg-surface p-3">
        {children}
      </div>
    </section>
  );
}

/** One place's sample, in the samples' own language (read inside `SampleLocale`). */
function PlaceSample({
  place,
  output,
  academyName,
  mode,
}: {
  place: WallPlace;
  output: ThemeOutput;
  academyName: string;
  mode: PreviewMode;
}) {
  // The sport words come from the academy's own sport, in the samples' language.
  const words = useSampleWords();
  switch (place) {
    case "console":
      return <ConsoleSample academyName={academyName} mode={mode} output={output} words={words} />;
    case "signIn":
      return <SignInSample academyName={academyName} mode={mode} output={output} />;
    case "email":
      return <EmailSample academyName={academyName} output={output} words={words} />;
    case "invoice":
      return <InvoiceSample academyName={academyName} output={output} words={words} />;
    case "family":
      return <ParentSample academyName={academyName} mode={mode} output={output} words={words} />;
    case "kiosk":
      return <KioskSample academyName={academyName} mode={mode} output={output} words={words} />;
  }
}

export function PreviewWall({
  output,
  academyName,
  dirty,
  onBack,
}: {
  output: ThemeOutput;
  academyName: string;
  /** The draft differs from what is saved: the "Not saved yet" chip shows. */
  dirty: boolean;
  onBack: () => void;
}) {
  const { t, locale } = useI18n();
  const [language, setLanguage] = useState<WallLanguage>(locale === "ar" ? "ar" : "en");
  const [mode, setMode] = useState<PreviewMode>("light");
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4" data-testid="preview-wall">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="type-h3" id={headingId}>
            {t("console.brand.r128.wall.title")}
          </h2>
          <p className="type-small text-muted">{t("console.brand.studio.wall.helper")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {dirty ? (
            <StatusChip icon={Eye} label={t("console.brand.studio.notSaved")} tone="accent" />
          ) : null}
          <Button size="sm" variant="secondary" onPress={onBack}>
            <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("console.brand.studio.wall.back")}
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <ViewSegment<WallLanguage>
          ariaLabel={t("console.brand.studio.wall.language")}
          options={LANGUAGES.map((id) => ({
            id,
            // A language is named in its own script, never by a flag.
            label: ACADEMORIX_LOCALES.get(id).nativeLabel,
          }))}
          size="sm"
          value={language}
          onChange={setLanguage}
        />
        <ViewSegment<PreviewMode>
          ariaLabel={t("theming.branding.preview.mode")}
          options={[
            { id: "light", label: t("theming.mode.light") },
            { id: "dark", label: t("theming.mode.dark") },
          ]}
          size="sm"
          value={mode}
          onChange={setMode}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {PLACES.map((p) => (
          <Panel key={p.id} caption={t(p.caption)} title={t(p.title)}>
            <SampleLocale locale={language}>
              <PlaceSample academyName={academyName} mode={mode} output={output} place={p.id} />
            </SampleLocale>
          </Panel>
        ))}
      </div>
    </section>
  );
}

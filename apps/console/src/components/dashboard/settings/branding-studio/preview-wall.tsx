import type { ThemeOutput } from "@academorix/theming";
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions";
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
import type { SampleWords } from "../branding-editor/sample-words";
import { KioskSample, SignInSample } from "./wall-samples";

/*
 * The preview wall (ACA-2644, board BrandPreview): the UNSAVED brand on the six places families and
 * staff see it, full width in the Branding page's Preview tab. Two segments choose the view of the
 * same samples: the language (English or Arabic, each in its own script, laid out in its own
 * direction) and the mode (light or dark; emails and print stay light, as they really are). Saving
 * stays in the page's save bar; "Back to branding" returns to the form.
 */

type WallLanguage = "en" | "ar";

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

export function PreviewWall({
  output,
  academyName,
  words,
  dirty,
  onBack,
}: {
  output: ThemeOutput;
  academyName: string;
  words: SampleWords;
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
          options={(["en", "ar"] as const).map((id) => ({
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
      <SampleLocale locale={language}>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Panel
            caption={t("console.brand.studio.wall.console.caption")}
            title={t("console.brand.r128.wall.console")}
          >
            <ConsoleSample academyName={academyName} mode={mode} output={output} words={words} />
          </Panel>
          <Panel
            caption={t("console.brand.studio.wall.signIn.caption")}
            title={t("console.brand.studio.wall.signIn.name")}
          >
            <SignInSample academyName={academyName} mode={mode} output={output} />
          </Panel>
          <Panel
            caption={t("console.brand.studio.wall.email.caption")}
            title={t("console.brand.studio.wall.email.name")}
          >
            <EmailSample academyName={academyName} output={output} words={words} />
          </Panel>
          <Panel
            caption={t("console.brand.studio.wall.invoice.caption")}
            title={t("console.brand.studio.wall.invoice.name")}
          >
            <InvoiceSample academyName={academyName} output={output} words={words} />
          </Panel>
          <Panel
            caption={t("console.brand.studio.wall.family.caption")}
            title={t("console.brand.studio.wall.family.name")}
          >
            <ParentSample academyName={academyName} mode={mode} output={output} words={words} />
          </Panel>
          <Panel
            caption={t("console.brand.studio.wall.kiosk.caption")}
            title={t("console.brand.studio.wall.kiosk.name")}
          >
            <KioskSample academyName={academyName} mode={mode} output={output} words={words} />
          </Panel>
        </div>
      </SampleLocale>
    </section>
  );
}

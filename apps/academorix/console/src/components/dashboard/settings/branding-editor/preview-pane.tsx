import type { ThemeOutput } from "@academorix/theming";
import { motion, useReducedMotion } from "motion/react";
import { useId, useState } from "react";

import { useI18n } from "@/components/i18n/i18n";
import { useTheme } from "@/components/theme/theme";

import { PageTabs } from "#components/dashboard/layout/page-tabs";
import { ViewSegment } from "#components/dashboard/layout/view-segment";
import { ConsoleSample } from "./console-sample";
import { EmailSample } from "./email-sample";
import { CoachSample, ParentSample } from "./phone-samples";
import { academyAccentVars, type PreviewMode } from "./preview-frame";
import { useSampleWords } from "./sample-words";

type PreviewTab = "console" | "parent" | "coach" | "email";

/*
 * The live preview of the Branding editor: Console, Parent app, Coach app and Email, each drawn
 * from the UNSAVED draft (`output` of `previewTheme`), with a light / dark switch that changes the
 * samples only, never the page. The editor keeps this in view while the controls scroll.
 */
export function PreviewPane({ output, academyName }: { output: ThemeOutput; academyName: string }) {
  const { t } = useI18n();
  const { resolvedTheme } = useTheme();
  const reduce = useReducedMotion();
  const headingId = useId();
  const words = useSampleWords();
  const [tab, setTab] = useState<PreviewTab>("console");
  const [mode, setMode] = useState<PreviewMode>(resolvedTheme === "dark" ? "dark" : "light");
  const name = academyName || t("console.onb.branding.yourAcademy");

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-3"
      data-testid="branding-preview"
      // The preview's own tabs and switch wear the academy's accent, never a personal colour.
      style={academyAccentVars(output, resolvedTheme === "dark" ? "dark" : "light")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold" id={headingId}>
          {t("theming.branding.preview.title")}
        </h2>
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
      <p className="type-small text-muted">{t("theming.branding.preview.helper2")}</p>
      <PageTabs<PreviewTab>
        ariaLabel={t("theming.branding.preview.tabs")}
        panelClassName="pt-3"
        param={false}
        tabs={[
          { id: "console", label: t("theming.branding.preview.tab.console") },
          { id: "parent", label: t("theming.branding.preview.tab.parent") },
          { id: "coach", label: t("theming.branding.preview.tab.coach") },
          { id: "email", label: t("theming.branding.preview.tab.email") },
        ]}
        value={tab}
        onChange={setTab}
      >
        {/* A change fades in over 240 ms, at once under reduced motion. */}
        <PageTabs.Panel id="console">
          <Fade hash={output.hash} reduce={reduce}>
            <ConsoleSample academyName={name} mode={mode} output={output} words={words} />
          </Fade>
        </PageTabs.Panel>
        <PageTabs.Panel id="parent">
          <Fade hash={output.hash} reduce={reduce}>
            <ParentSample academyName={name} mode={mode} output={output} words={words} />
          </Fade>
        </PageTabs.Panel>
        <PageTabs.Panel id="coach">
          <Fade hash={output.hash} reduce={reduce}>
            <CoachSample academyName={name} mode={mode} output={output} words={words} />
          </Fade>
        </PageTabs.Panel>
        <PageTabs.Panel id="email">
          <Fade hash={output.hash} reduce={reduce}>
            <EmailSample academyName={name} output={output} words={words} />
          </Fade>
          <p className="type-caption mt-2 text-muted">{t("theming.branding.preview.emailLight")}</p>
        </PageTabs.Panel>
      </PageTabs>
    </section>
  );
}

function Fade({
  hash,
  reduce,
  children,
}: {
  hash: string;
  reduce: boolean | null;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      key={hash}
      animate={{ opacity: 1 }}
      initial={{ opacity: reduce ? 1 : 0.6 }}
      transition={{ duration: reduce ? 0 : 0.24 }}
    >
      {children}
    </motion.div>
  );
}

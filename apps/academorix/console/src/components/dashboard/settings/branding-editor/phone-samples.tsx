import type { ThemeOutput } from "@academorix/theming";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { useI18n } from "@/components/i18n/i18n";

import { Chip, Crest, Frame, type PreviewMode } from "./preview-frame";
import type { SampleWords } from "./sample-words";

/*
 * Static phone-frame samples of the two apps, drawn from the draft theme: a parent's home (child
 * card, next session, pay button) and a coach's home (today's sessions, take attendance). A 390 ×
 * 844 phone at about half scale. Words for the sport come from the academy's own sport.
 */

function Phone({
  output,
  mode,
  academyName,
  title,
  children,
}: {
  output: ThemeOutput;
  mode: PreviewMode;
  academyName: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <Frame appCorners className="mx-auto w-[220px]" mode={mode} output={output}>
      <div className="flex h-[440px] flex-col">
        <div className="flex items-center gap-1.5 px-3 pt-6 pb-2">
          <Crest academyName={academyName} mode={mode} output={output} size={20} />
          <span className="truncate text-[10px] font-semibold">{academyName}</span>
        </div>
        <div className="flex-1 space-y-2 px-3">
          <span className="block font-display type-body font-black uppercase italic">{title}</span>
          {children}
        </div>
        <div aria-hidden className="flex justify-around border-t border-separator bg-surface py-2">
          {[0, 1, 2, 3].map((i) => (
            <span
              key={i}
              className={clsx("size-2.5 rounded-full", i === 0 ? "bg-accent" : "bg-default")}
            />
          ))}
        </div>
      </div>
    </Frame>
  );
}

function SampleCard({ children }: { children: ReactNode }) {
  return (
    <div
      className="space-y-1 border border-border bg-surface p-2"
      style={{
        borderRadius: "calc(var(--radius) * 1.5)",
        // CN-1a: a stripe reads the readable accent (`mark`), never the key's ledge colour.
        borderInlineStart: "3px solid var(--mark)",
      }}
    >
      {children}
    </div>
  );
}

function PrimaryButton({ children }: { children: ReactNode }) {
  return (
    <span
      className="block bg-accent py-1.5 text-center text-[11px] font-semibold text-accent-foreground"
      style={{ borderRadius: "var(--radius)" }}
    >
      {children}
    </span>
  );
}

export function ParentSample({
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
  return (
    <Phone
      academyName={academyName}
      mode={mode}
      output={output}
      title={t("theming.branding.preview.parent.title")}
    >
      <SampleCard>
        <span className="block text-[11px] font-semibold">
          {t("theming.branding.preview.parent.child")}
        </span>
        <span className="block text-[10px] text-muted">{words.team}</span>
        <Chip tone="success">{t("theming.branding.preview.paid")}</Chip>
      </SampleCard>
      <SampleCard>
        <span className="block text-[10px] text-muted">
          {t("theming.branding.preview.parent.next", { training: words.training })}
        </span>
        <span className="block text-[11px] font-semibold">{words.time}</span>
      </SampleCard>
      <PrimaryButton>{t("theming.branding.preview.parent.pay")}</PrimaryButton>
    </Phone>
  );
}

export function CoachSample({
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
  return (
    <Phone
      academyName={academyName}
      mode={mode}
      output={output}
      title={t("theming.branding.preview.coach.title")}
    >
      {[0, 1].map((i) => (
        <SampleCard key={i}>
          <span className="block text-[11px] font-semibold">{words.team}</span>
          <span className="block text-[10px] text-muted">{words.time}</span>
          <span className="block text-[10px] text-muted">
            {t("theming.branding.preview.coach.athletes", { count: 18 })}
          </span>
        </SampleCard>
      ))}
      <PrimaryButton>{t("theming.branding.preview.action")}</PrimaryButton>
    </Phone>
  );
}

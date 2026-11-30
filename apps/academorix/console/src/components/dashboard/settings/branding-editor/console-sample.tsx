import type { ThemeOutput } from "@academorix/theming";
import { clsx } from "clsx";

import { useI18n } from "@/components/i18n/i18n";

import { Chip, Crest, Frame, type PreviewMode } from "./preview-frame";
import type { SampleWords } from "./sample-words";

/** The console: sidebar with the crest and name, a page title, an action, a search field and a list. */
export function ConsoleSample({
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
  const rows = [
    { team: words.team, paid: true },
    { team: words.team, paid: false },
  ];
  return (
    <Frame mode={mode} output={output}>
      <div className="flex min-h-[260px]">
        <aside className="hidden w-32 shrink-0 flex-col gap-2 border-e border-separator bg-surface p-2 sm:flex">
          <div className="flex items-center gap-1.5">
            <Crest academyName={academyName} mode={mode} output={output} size={20} />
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
              {i === 1 ? words.sessions : "·····"}
            </span>
          ))}
        </aside>
        <div className="flex-1 space-y-2 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-display type-small font-black uppercase italic">
              {words.sessions}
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
            style={{ borderRadius: "var(--radius-surface-size)" }}
          >
            {rows.map((r, i) => (
              <div key={i} className="flex items-center justify-between gap-2 px-2 py-1.5">
                <span className="min-w-0">
                  <span className="block truncate text-[11px] font-semibold">{r.team}</span>
                  <span className="block text-[10px] text-muted">{words.time}</span>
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
  );
}

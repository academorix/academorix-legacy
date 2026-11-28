import type { ThemeOutput } from "@academorix/theming";
import {
  ArrowRight,
  ArrowRotateLeft,
  Check,
  Eye,
  House,
  Pencil,
  TriangleExclamation,
  Xmark,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { useId, type ReactNode } from "react";

import { StatusChip } from "@/components/platform";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";

import { SpotIllustration } from "../../spot-illustration";
import {
  Crest,
  Frame,
  academyAccentVars,
  type PreviewMode,
} from "../branding-editor/preview-frame";

/*
 * The "Live sample" rail (ACA-2644, board BrandStudio): beside the form, sticky while it scrolls,
 * the UNSAVED brand on one small console card in Light and one in Dark, stacked: the academy's crest
 * and name, the current page, a main button, a switch, a box, a count, a link and the three payment
 * states. Each card re-declares the theme's variables from `output` (no colour is written here), so
 * a colour that only works in one mode shows at once. Under it: the way to the preview wall and the
 * reset. The rail carries the academy's own accent for its chip and link (ACA-2372).
 */

/** The two modes, stacked: Light, then Dark. */
const MODES: readonly PreviewMode[] = ["light", "dark"];

function Pill({
  tone,
  icon,
  children,
}: {
  tone: "success" | "warning" | "danger";
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 px-1.5 py-0.5 type-caption font-semibold",
        tone === "success" && "bg-success-soft text-success-soft-foreground",
        tone === "warning" && "bg-warning-soft text-warning-soft-foreground",
        tone === "danger" && "bg-danger-soft text-danger-soft-foreground",
      )}
      style={{ borderRadius: "var(--radius-pill)" }}
    >
      {icon}
      {children}
    </span>
  );
}

/** One small console card in a mode, drawn only from the draft's tokens. */
export function SampleCard({
  output,
  mode,
  academyName,
}: {
  output: ThemeOutput;
  mode: PreviewMode;
  academyName: string;
}) {
  const { t, locale } = useI18n();
  return (
    <Frame label={t(`theming.mode.${mode}`)} mode={mode} output={output}>
      <div className="space-y-3 bg-surface p-3">
        <div className="flex items-center gap-2">
          <Crest academyName={academyName} mode={mode} output={output} size={28} />
          <span className="min-w-0 flex-1">
            <span className="block truncate type-small font-semibold">{academyName}</span>
            <span className="block truncate type-caption text-muted">
              {t("console.brand.studio.sample.all", {
                levelPlural: t("scope.branch.other").toLocaleLowerCase(locale),
              })}
            </span>
          </span>
          <Pencil aria-hidden className="size-3.5 shrink-0 text-muted" />
        </div>
        <div className="flex items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 bg-accent-soft px-2 py-1 type-caption font-semibold text-accent-soft-foreground"
            style={{ borderRadius: "var(--radius)" }}
          >
            <House aria-hidden className="size-3.5" />
            {t("console.brand.studio.sample.home")}
          </span>
          <span
            className="bg-accent px-2.5 py-1 type-caption font-semibold text-accent-foreground"
            style={{ borderRadius: "var(--radius)" }}
          >
            {t("console.brand.studio.sample.save")}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            aria-hidden
            className="flex h-4 w-7 items-center justify-end bg-accent px-0.5"
            style={{ borderRadius: "var(--radius-pill)" }}
          >
            <span
              className="size-3 bg-accent-foreground"
              style={{ borderRadius: "var(--radius-pill)" }}
            />
          </span>
          <span
            aria-hidden
            className="grid size-4 place-items-center rounded-control bg-accent text-accent-foreground"
          >
            <Check className="size-3" />
          </span>
          <span
            className="grid size-5 place-items-center bg-accent type-caption font-bold text-accent-foreground tabular-nums"
            style={{ borderRadius: "var(--radius-pill)" }}
          >
            3
          </span>
          <span className="ms-auto type-caption">
            {t("console.brand.studio.sample.fees")}{" "}
            <span className="text-link underline">{t("console.brand.studio.sample.invoice")}</span>
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Pill icon={<Check aria-hidden className="size-2.5" />} tone="success">
            {t("theming.branding.preview.paid")}
          </Pill>
          <Pill icon={<TriangleExclamation aria-hidden className="size-2.5" />} tone="warning">
            {t("console.brand.studio.sample.dueSoon")}
          </Pill>
          <Pill icon={<Xmark aria-hidden className="size-2.5" />} tone="danger">
            {t("console.brand.studio.sample.late")}
          </Pill>
        </div>
      </div>
    </Frame>
  );
}

export function LiveSampleRail({
  output,
  academyName,
  dirty,
  canEdit,
  onOpenWall,
  onReset,
}: {
  output: ThemeOutput;
  academyName: string;
  dirty: boolean;
  canEdit: boolean;
  onOpenWall: () => void;
  onReset: () => void;
}) {
  const { t } = useI18n();
  const { resolvedTheme } = useTheme();
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="space-y-4"
      data-testid="branding-preview"
      // The rail's own chip and link wear the academy's accent, never a personal colour.
      style={academyAccentVars(output, resolvedTheme === "dark" ? "dark" : "light")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="type-small font-semibold" id={headingId}>
          {t("console.brand.studio.sample.title")}
        </h2>
        {dirty ? (
          <StatusChip icon={Eye} label={t("console.brand.studio.notSaved")} tone="accent" />
        ) : null}
      </div>
      <div className="space-y-3">
        {MODES.map((mode) => (
          <SampleCard key={mode} academyName={academyName} mode={mode} output={output} />
        ))}
      </div>
      <Button className="px-0" size="sm" variant="ghost" onPress={onOpenWall}>
        {t("console.brand.studio.openWall")}
        <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
      </Button>
      <div className="flex items-start gap-3">
        <SpotIllustration className="size-16 shrink-0" name="branding" />
        <p className="type-small text-muted">{t("console.brand.studio.keeps")}</p>
      </div>
      {canEdit ? (
        <Button size="sm" variant="danger-soft" onPress={onReset}>
          <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          {t("console.brand.studio.reset")}
        </Button>
      ) : null}
    </section>
  );
}

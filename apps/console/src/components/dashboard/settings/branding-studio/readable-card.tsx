import { ArrowRight, CircleCheck, Sliders, TriangleExclamation } from "@gravity-ui/icons";
import { ColorSwatch } from "@heroui/react";

import { StatusChip, type StatusTone } from "@/components/platform";
import { useI18n } from "@/lib/i18n";

import { SettingsCard } from "../kit";
import {
  readableChecks,
  readableSummary,
  roleState,
  type ColourRole,
  type ReadableCheck,
  type ReadableInput,
  type ReadableState,
} from "./readable-model";

/*
 * "Readable everywhere" (ACA-2644, board BrandStudio): the six checks of `readableChecks` on the
 * draft, each with its state as a chip with an icon and a word (Passes, Fixed for you, Check this),
 * what it means in a sentence and, where the theme moved a shade, the chosen colour and the one it
 * draws (with their values for a screen reader). Colour is never the only signal.
 */

const STATE: Record<ReadableState, { tone: StatusTone; icon: typeof CircleCheck }> = {
  passes: { tone: "success", icon: CircleCheck },
  fixed: { tone: "warning", icon: Sliders },
  check: { tone: "danger", icon: TriangleExclamation },
};

function CheckRow({ check }: { check: ReadableCheck }) {
  const { t, format } = useI18n();
  const s = STATE[check.state];
  const statuses = check.statuses?.length
    ? format.list(
        check.statuses.map((x) => t(`console.brand.studio.readable.status.${x}`)),
        "conjunction",
      )
    : "";
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1.5 border-t border-separator px-4 py-3 first:border-t-0">
      <span className="w-28 shrink-0">
        <StatusChip
          icon={s.icon}
          label={t(`console.brand.studio.readable.state.${check.state}`)}
          tone={s.tone}
        />
      </span>
      <span className="min-w-48 flex-1">
        <span className="type-small block font-semibold">
          {t(`console.brand.studio.readable.${check.id}.title`)}
        </span>
        <span className="type-small block text-muted">
          {check.reason === "default"
            ? t("console.brand.studio.readable.default")
            : check.reason === "low"
              ? t("console.brand.studio.readable.low", {
                  ratio: check.ratio ?? "",
                  min: check.min ?? "",
                })
              : t.dynamic(
                  `console.brand.studio.readable.${check.id}.${check.reason}`,
                  check.reason,
                  {
                    ratio: check.ratio ?? "",
                    statuses,
                  },
                )}
        </span>
      </span>
      {check.from && check.to ? (
        <div className="flex shrink-0 items-center gap-1.5">
          <ColorSwatch
            aria-label={t("console.brand.studio.readable.chosen", { hex: check.from })}
            color={check.from}
            size="sm"
          />
          <ArrowRight aria-hidden className="size-3.5 text-muted rtl:-scale-x-100" />
          <ColorSwatch
            aria-label={t("console.brand.studio.readable.drawn", { hex: check.to })}
            color={check.to}
            size="sm"
          />
        </div>
      ) : null}
    </li>
  );
}

export function ReadableCard({ input }: { input: ReadableInput }) {
  const { t } = useI18n();
  const checks = readableChecks(input);
  const summary = readableSummary(checks);
  return (
    <SettingsCard
      action={
        summary.toCheck ? (
          <StatusChip
            icon={TriangleExclamation}
            label={t("console.brand.studio.readable.toCheck", { count: summary.toCheck })}
            tone="danger"
          />
        ) : (
          <StatusChip
            icon={CircleCheck}
            label={t("console.brand.studio.readable.all", { count: summary.total })}
            tone="success"
          />
        )
      }
      flush
      helper={t("console.brand.studio.readable.helper")}
      title={t("console.brand.studio.readable.title")}
    >
      <ul data-testid="readable-checks">
        {checks.map((c) => (
          <CheckRow key={c.id} check={c} />
        ))}
      </ul>
    </SettingsCard>
  );
}

/**
 * The readable line under one colour's picker (colour roles): that colour's state across the checks
 * that read it, as a chip with an icon and a word and a sentence pointing to "Readable everywhere".
 */
export function RoleReadable({ input, role }: { input: ReadableInput; role: ColourRole }) {
  const { t } = useI18n();
  const state = roleState(readableChecks(input), role);
  const s = STATE[state];
  return (
    <div
      className="flex flex-wrap items-center gap-x-2 gap-y-1 type-small text-muted"
      data-testid={`readable-role-${role}`}
    >
      <StatusChip
        icon={s.icon}
        label={t(`console.brand.studio.readable.state.${state}`)}
        tone={s.tone}
      />
      <span className="min-w-0 flex-1">{t(`console.brand.studio.colours.readable.${state}`)}</span>
    </div>
  );
}

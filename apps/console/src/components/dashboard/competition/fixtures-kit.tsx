import type { FixtureView } from "@academorix/api";
import { Ban, CircleCheck, CircleMinus, CircleXmark, Clock } from "@gravity-ui/icons";
import { Tooltip } from "@heroui/react";
import { clsx } from "clsx";

import { StatusChip } from "@/components/platform/status";
import { useT } from "@/components/i18n/i18n";
import { formatDate, formatTime } from "../format";

/** "14 Nov 2026 · 18:00": the academy's date and time, in the person's language. */
export const whenLabel = (iso: string) => `${formatDate(iso.slice(0, 10))} · ${formatTime(iso)}`;

/** A fixture's state or result: tone + icon + word, never colour alone (S7). */
export function OutcomeChip({ f }: { f: Pick<FixtureView, "outcome" | "status"> }) {
  const t = useT();
  if (f.status === "cancelled")
    return <StatusChip icon={Ban} label={t("console.rest.competition.cancelled")} tone="default" />;
  if (f.status === "postponed")
    return (
      <StatusChip icon={Clock} label={t("console.rest.competition.postponed")} tone="warning" />
    );
  if (!f.outcome) return null;
  if (f.outcome === "win")
    return (
      <StatusChip
        icon={CircleCheck}
        label={t("console.rest.competition.outcome.win")}
        tone="success"
      />
    );
  if (f.outcome === "loss")
    return (
      <StatusChip
        icon={CircleXmark}
        label={t("console.rest.competition.outcome.loss")}
        tone="danger"
      />
    );
  return (
    <StatusChip
      icon={CircleMinus}
      label={t("console.rest.competition.outcome.draw")}
      tone="default"
    />
  );
}

/** A side's name: ours in bold, a withdrawn entry muted with its word. */
export function Side({
  name,
  ours,
  withdrawn,
}: {
  name: string;
  ours: boolean;
  withdrawn?: boolean;
}) {
  const t = useT();
  return (
    <span className={clsx(ours && "font-semibold", withdrawn && "text-muted")}>
      {name}
      {withdrawn ? ` · ${t("console.rest.competition.withdrawn")}` : null}
    </span>
  );
}

/**
 * A person's or team's name that is cut at its end when the row is narrow, with the full name
 * in a tooltip on a focusable trigger (ui.md 5g.7: names truncate with the full text available).
 * Only the name goes in here: chips, clubs and numbers sit beside it so they are never cut.
 */
export function TruncatedName({ name, className }: { name: string; className?: string }) {
  return (
    <Tooltip delay={300}>
      <Tooltip.Trigger
        className={clsx(
          "block min-w-0 max-w-full truncate rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
          className,
        )}
      >
        {name}
      </Tooltip.Trigger>
      <Tooltip.Content placement="top">{name}</Tooltip.Content>
    </Tooltip>
  );
}

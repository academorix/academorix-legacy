import type { PauseReason, VisitChecklist } from "@academorix/oversight-api";
import { useVisitTime } from "@academorix/oversight-api/react";
import { Clock, CirclePause } from "@gravity-ui/icons";
import { Button, Dropdown, Label } from "@heroui/react";

import { StatusChip } from "@/components/kit-console/status-chip";
import { MenuButton } from "@/components/menu-button/menu-button";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useOutbox, useVisitWrites } from "@/components/inspector-outbox/inspector-outbox";
import { useTick } from "@/hooks/use-tick";
import { durationParts, liveModeOf, PAUSE_REASONS } from "@/functions/visit-mode.function";

/*
 * Where the visit stands, from Start to Close (apps/academorix/docs/src/internal/oversight/inspection-wave-5.md, wave 5 piece 1): a chip
 * (on site or paused), the time on site, and Pause with its reason or Resume. The time is taken by the app, never
 * typed: the server's count when it was last asked, plus the time since while the visit is active, with a pause or a
 * resume still waiting on this phone laid over it (`liveModeOf`), so a press stops or starts the clock at once, with
 * no signal too. The inspector is told what is kept: the time the app is open on the visit, never where they are.
 */

/** The server's count is asked again this often while the bar is open (the clock itself ticks on the phone). */
const READ_EVERY_MS = 30_000;

export function VisitModeBar({ checklist }: { checklist: VisitChecklist }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const id = checklist.inspection.id;
  const read = useVisitTime(id, READ_EVERY_MS);
  const outbox = useOutbox();
  const writes = useVisitWrites();
  const now = useTick(true, 1000);

  const base = read.data
    ? {
        mode: read.data.mode,
        onSiteSeconds: read.data.onSiteSeconds,
        ...(read.data.pauseReason ? { pauseReason: read.data.pauseReason } : {}),
      }
    : undefined;
  const live = liveModeOf(base, outbox.items, id, read.dataUpdatedAt || now, now);
  // Before the start and after the close there is nothing to pause: the bar is for the visit under way.
  if (live.mode !== "active" && live.mode !== "paused") return null;

  const { hours, minutes } = durationParts(live.onSiteSeconds);
  const time =
    hours > 0
      ? t("oversight.visit.mode.time.hm", { hours: n(hours), minutes: n(minutes) })
      : t("oversight.visit.mode.time.m", { minutes: n(minutes) });
  const paused = live.mode === "paused";

  return (
    <section
      aria-label={t("oversight.visit.mode.label")}
      className="space-y-2 rounded-surface bg-surface p-3.5 text-sm shadow-surface"
      data-testid="visit-mode-bar"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip
            icon={paused ? CirclePause : Clock}
            label={t(`oversight.visit.mode.chip.${live.chip}`)}
            tone={paused ? "warning" : "success"}
          />
          <span className="font-medium" data-testid="visit-mode-time">
            {time}
          </span>
        </div>
        {paused ? (
          <Button
            isDisabled={!writes}
            size="sm"
            variant="primary"
            onPress={() => void writes?.resume(checklist)}
          >
            {t("oversight.visit.mode.resume")}
          </Button>
        ) : (
          <MenuButton
            label={t("oversight.visit.mode.pauseMenu")}
            placement="bottom end"
            renderTrigger={(open) => (
              <Button isDisabled={!writes} size="sm" variant="secondary" onPress={open}>
                {t("oversight.visit.mode.pause")}
              </Button>
            )}
            onAction={(key) => void writes?.pause(checklist, { reason: key as PauseReason })}
          >
            {PAUSE_REASONS.map((reason) => (
              <Dropdown.Item
                key={reason}
                id={reason}
                textValue={t(`oversight.visit.mode.reason.${reason}`)}
              >
                <Label>{t(`oversight.visit.mode.reason.${reason}`)}</Label>
              </Dropdown.Item>
            ))}
          </MenuButton>
        )}
      </div>
      {paused && live.pauseReason ? (
        <p className="text-muted">
          {t("oversight.visit.mode.pausedFor", {
            reason: t(`oversight.visit.mode.reason.${live.pauseReason}`),
          })}
        </p>
      ) : null}
      {live.waiting ? <p className="text-muted">{t("oversight.visit.mode.waiting")}</p> : null}
      <p className="text-xs text-muted">{t("oversight.visit.mode.kept")}</p>
    </section>
  );
}

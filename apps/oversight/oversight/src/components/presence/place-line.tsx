import type { PlaceCheck } from "@academorix/oversight-api";
import { TriangleExclamation, CircleCheck, CircleInfo } from "@gravity-ui/icons";

import { ActionLink } from "@/components/pressable/pressable";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { navigateUrl, type PlaceReading } from "@/functions/device-place.function";
import {
  distanceParts,
  type LocalCheck,
  type PlaceStatus,
  type StartAction,
} from "@/functions/presence.function";

/*
 * Where the phone stands against the place, in words: how far, whether that is the place, and "Navigate" when it is
 * not. A distance is never a map pin of the inspector (no trail, no marker): a sentence only.
 */

export function useDistanceWords() {
  const { t } = useI18n();
  const { n } = useFmt();
  return (metres: number): string => {
    const d = distanceParts(metres);
    if (d.kind === "here") return t("oversight.presence.distance.here");
    return d.kind === "metres"
      ? t("oversight.presence.distance.metres", { n: n(d.n) })
      : t("oversight.presence.distance.km", { n: n(d.n) });
  };
}

export function PlaceLine({
  status,
  reading,
  check,
  local,
  action,
  offline,
  navigateTo,
}: {
  status: PlaceStatus;
  reading: PlaceReading | null;
  check: PlaceCheck | null;
  local: LocalCheck | null;
  action: StartAction;
  offline: boolean;
  /** Where "Navigate" goes: the server's answer, or the place in the pack. */
  navigateTo: readonly [number, number] | null;
}) {
  const { t } = useI18n();
  const words = useDistanceWords();
  const metres = check?.distanceM ?? local?.distanceM ?? null;
  const Glyph =
    status === "at_place" ? CircleCheck : status === "unknown" ? CircleInfo : TriangleExclamation;
  return (
    <div
      aria-live="polite"
      className="space-y-1.5 rounded-surface bg-surface-secondary p-3 text-sm"
    >
      <p className="flex items-start gap-2 font-medium" data-testid="place-status">
        <Glyph aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span>
          {status === "unknown"
            ? t("oversight.presence.status.unknown")
            : status === "no_signal"
              ? t("oversight.presence.status.no_signal", {
                  why: t(
                    `oversight.presence.declined.${reading?.kind === "declined" ? reading.reason : "other"}`,
                  ),
                })
              : status === "at_place"
                ? t("oversight.presence.status.at_place")
                : t(`oversight.presence.status.${status}`, {
                    distance: metres === null ? "" : words(metres),
                  })}
        </span>
      </p>
      {offline ? <p className="text-muted">{t("oversight.presence.offline.line")}</p> : null}
      {action.kind === "locked" && action.why === "offline_no_challenge" ? (
        <p className="text-muted">{t("oversight.presence.offline.noChallenge")}</p>
      ) : null}
      {navigateTo && (status === "off_site" || status === "near") ? (
        <ActionLink newTab href={navigateUrl(navigateTo)}>
          {t("oversight.presence.navigate")}
        </ActionLink>
      ) : null}
    </div>
  );
}

import type { MapAcademyRow } from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import { useAskForLocation, useIntentKey } from "@academorix/oversight-api/react";
import { Clock } from "@gravity-ui/icons";
import { Button } from "@heroui/react";

import { StatusChip } from "@/components/kit-console/status-chip";
import { Notice } from "@/components/notice/notice";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";

/*
 * "Ask for a location" (board CcMapExplore, the area's drawer): an academy with no branch
 * location yet is not on the map, though it is in every count. The note says so; the row names
 * the application and asks the academy to add one. Who may ask, and that it was asked, are the
 * server's (`canAskForLocation`, `locationAsk`).
 */

/** The note above an area's academies: how many are not on the map and that they still count. */
export function NotOnMapNotice({ rows }: { rows: readonly MapAcademyRow[] }) {
  const { t } = useI18n();
  const count = rows.filter((r) => !r.onMap).length;
  if (!count) return null;
  return <Notice kind="info" title={t("oversight.drawer.area.notOnMap", { count })} />;
}

/** What goes under the row of an academy that is not on the map: its application, and the ask. */
export function NotOnMapRow({ row }: { row: MapAcademyRow }) {
  const { t, text } = useI18n();
  const { day } = useFmt();
  const ask = useAskForLocation();
  // One intent per academy row: a retry after a lost answer replays the first ask.
  const intent = useIntentKey();
  const academy = text(row.academy.name);
  const send = () =>
    ask.mutate(
      { academyId: row.academy.id },
      {
        intentKey: intent,
        onSuccess: () => notify.success(t("oversight.map.location.done", { academy })),
        onError: (error) => {
          const reason = isApiError(error, "failed_precondition")
            ? error.reason
            : isApiError(error, "permission_denied")
              ? "permission_denied"
              : undefined;
          notify.error(
            reason === "already_asked" ||
              reason === "already_on_map" ||
              reason === "permission_denied"
              ? t(`oversight.map.location.error.${reason}`)
              : t("oversight.map.location.error.generic"),
          );
        },
      },
    );
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2.5">
      <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <StatusChip icon={Clock} label={t("oversight.drawer.area.notOnMapChip")} tone="warning" />
        <span dir="ltr">
          {row.licence.date
            ? t("oversight.map.location.applied", {
                number: row.licence.number,
                date: day(row.licence.date),
              })
            : row.licence.number}
        </span>
      </span>
      {row.locationAsk ? (
        <span className="text-xs text-muted">
          {t("oversight.map.location.askedBy", {
            date: day(row.locationAsk.on),
            name: text(row.locationAsk.by.name),
          })}
        </span>
      ) : row.canAskForLocation ? (
        <Button
          aria-label={t("oversight.map.location.askNamed", { academy })}
          isPending={ask.isPending}
          size="sm"
          variant="secondary"
          onPress={send}
        >
          {t("oversight.map.location.ask")}
        </Button>
      ) : null}
    </div>
  );
}

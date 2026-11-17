import type { OversightSession } from "@academorix/oversight-api";
import { useCorrectiveActions, useVisitExceptionCounts } from "@academorix/oversight-api/react";
import { Smartphone } from "@gravity-ui/icons";

import { ActionLink, Pressable } from "@/components/pressable";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

/*
 * The views of inspections (design canvas, boards CcInspectionRoute and CcCorrective:
 * "Calendar · Routes · Corrective actions 61"), under the page's header. The open corrective
 * actions are the server's count over the caller's reach. An official who makes visits also
 * finds the inspector app here.
 */
export type InspectionsTab =
  | "calendar"
  | "routes"
  | "corrective"
  | "exceptions"
  | "time"
  | "reviews";

export function InspectionsTabs({
  current,
  session,
}: {
  current: InspectionsTab;
  session: OversightSession;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const corrective = useCorrectiveActions({ limit: 1 });
  const open = corrective.data?.summary.open;
  // The exceptions are the office's: the tab and its count are for an official who reviews visits.
  const sees = session.can.reviewVisits;
  const exceptions = useVisitExceptionCounts({}, session.can.reviewVisits);
  const waiting = exceptions.data?.open;
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-separator">
      <nav aria-label={t("oversight.inspections.tabs.label")} className="flex flex-wrap gap-1">
        <Pressable href="/inspections" isSelected={current === "calendar"} look="nav">
          {t("oversight.inspections.tabs.calendar")}
        </Pressable>
        <Pressable href="/inspections/route" isSelected={current === "routes"} look="nav">
          {t("oversight.inspections.tabs.routes")}
        </Pressable>
        <Pressable href="/corrective" isSelected={current === "corrective"} look="nav">
          {t("oversight.inspections.tabs.corrective")}
          {open !== undefined ? (
            <span className="ms-1.5 text-muted">
              <span aria-hidden>{n(open)}</span>
              <span className="sr-only">
                {t("oversight.inspections.tabs.open", { count: n(open) })}
              </span>
            </span>
          ) : null}
        </Pressable>
        {sees ? (
          <Pressable
            href="/inspections/exceptions"
            isSelected={current === "exceptions"}
            look="nav"
          >
            {t("oversight.inspections.tabs.exceptions")}
            {waiting !== undefined ? (
              <span className="ms-1.5 text-muted">
                <span aria-hidden>{n(waiting)}</span>
                <span className="sr-only">
                  {t("oversight.inspections.tabs.waiting", { count: n(waiting) })}
                </span>
              </span>
            ) : null}
          </Pressable>
        ) : null}
        {sees ? (
          <Pressable href="/inspections/time" isSelected={current === "time"} look="nav">
            {t("oversight.inspections.tabs.time")}
          </Pressable>
        ) : null}
        {sees ? (
          <Pressable href="/inspections/reviews" isSelected={current === "reviews"} look="nav">
            {t("oversight.inspections.tabs.reviews")}
          </Pressable>
        ) : null}
      </nav>
      {session.can.conductInspections ? (
        <ActionLink
          className="mb-2"
          href="/inspector"
          icon={<Smartphone aria-hidden className="size-4 shrink-0" />}
        >
          {t("oversight.inspections.tabs.inspectorApp")}
        </ActionLink>
      ) : null}
    </div>
  );
}

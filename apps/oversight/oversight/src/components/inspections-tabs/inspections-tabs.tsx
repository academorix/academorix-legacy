import type { OversightSession } from "@academorix/oversight-api";
import { useCorrectiveActions, useVisitExceptionCounts } from "@academorix/oversight-api/react";
import { Smartphone } from "@gravity-ui/icons";
import { Chip, Tabs } from "@heroui/react";

import { ActionLink } from "@/components/pressable/pressable";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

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
      <Tabs selectedKey={current}>
        <Tabs.ListContainer className="max-w-full overflow-x-auto">
          <Tabs.List aria-label={t("oversight.inspections.tabs.label")}>
            <Tabs.Tab href="/inspections" id="calendar">
              {t("oversight.inspections.tabs.calendar")}
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab href="/inspections/route" id="routes">
              {t("oversight.inspections.tabs.routes")}
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab href="/corrective" id="corrective">
              {t("oversight.inspections.tabs.corrective")}
              {open !== undefined ? (
                <Chip className="ms-1.5" size="sm">
                  <Chip.Label>
                    <span aria-hidden>{n(open)}</span>
                    <span className="sr-only">
                      {t("oversight.inspections.tabs.open", { count: n(open) })}
                    </span>
                  </Chip.Label>
                </Chip>
              ) : null}
              <Tabs.Indicator />
            </Tabs.Tab>
            {sees ? (
              <Tabs.Tab href="/inspections/exceptions" id="exceptions">
                {t("oversight.inspections.tabs.exceptions")}
                {waiting !== undefined ? (
                  <Chip className="ms-1.5" size="sm">
                    <Chip.Label>
                      <span aria-hidden>{n(waiting)}</span>
                      <span className="sr-only">
                        {t("oversight.inspections.tabs.waiting", { count: n(waiting) })}
                      </span>
                    </Chip.Label>
                  </Chip>
                ) : null}
                <Tabs.Indicator />
              </Tabs.Tab>
            ) : null}
            {sees ? (
              <Tabs.Tab href="/inspections/time" id="time">
                {t("oversight.inspections.tabs.time")}
                <Tabs.Indicator />
              </Tabs.Tab>
            ) : null}
            {sees ? (
              <Tabs.Tab href="/inspections/reviews" id="reviews">
                {t("oversight.inspections.tabs.reviews")}
                <Tabs.Indicator />
              </Tabs.Tab>
            ) : null}
          </Tabs.List>
        </Tabs.ListContainer>
      </Tabs>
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

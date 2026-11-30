import type { PortalCase } from "@academorix/oversight-api";
import { CircleCheck, Clock, ScalesBalanced } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { Ltr, useCaseWords } from "@/components/case-kit/case-kit";
import { Panel, QueryState } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { EmptyState } from "@/components/kit-console/empty-state";
import { LoadMoreFoot } from "@/components/kit-console/load-more-foot";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import { PortalAppealSheet } from "@/components/portal-appeal-sheet/portal-appeal-sheet";
import { useRouteSheet } from "@/functions/drawer.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { appealOffer, academyAppealStatusKey } from "@/functions/portal-cases.function";

/*
 * The academy portal's cases (board PortalHome, "Cases and appeals"): the cases against the academy signed in,
 * newest first, each with the step it stands at, the step an appeal may be filed against and the window for
 * it, and the appeal the academy filed. A case names no official and nothing about the committee. "File an
 * appeal" opens the filing over the page (`?sheet=portal-appeal&ref=<caseId>`); after the window it still
 * files, and says the committee chair decides whether to accept it.
 */

function CaseCard({ c, onFile }: { c: PortalCase; onFile: () => void }) {
  const { t, td } = useI18n();
  const { date } = useFmt();
  const words = useCaseWords();
  const navigate = useNavigate();
  const offer = appealOffer(c);
  return (
    <li className="space-y-3 rounded-surface bg-surface p-4 shadow-surface sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">{words.title(c.caseTitleKey)}</h3>
        <span className="text-sm text-muted">
          <Ltr>{c.caseId}</Ltr>
        </span>
        <span className="ms-auto flex flex-wrap items-center gap-2">
          {c.step ? (
            <StatusChip
              icon={Clock}
              label={td(`oversight.case.step.${c.step}`, c.step)}
              tone="default"
            />
          ) : null}
          {c.closed ? (
            <StatusChip icon={CircleCheck} label={t("oversight.case.step.closed")} tone="success" />
          ) : null}
        </span>
      </div>
      {c.appealable ? (
        <p className="text-sm">
          {t(
            c.appealable.open
              ? "oversight.portalCases.window.open"
              : "oversight.portalCases.window.closed",
            {
              step: td(`oversight.case.step.${c.appealable.step}`, c.appealable.step),
              issued: date(c.appealable.issuedOn),
              ends: date(c.appealable.windowEndsOn),
            },
          )}
        </p>
      ) : (
        <p className="text-sm text-muted">{t("oversight.portalCases.nothingToAppeal")}</p>
      )}
      {c.appeal ? (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <StatusChip
            icon={ScalesBalanced}
            label={t(`oversight.portalCases.appeal.${academyAppealStatusKey(c.appeal.status)}`)}
            tone={c.appeal.status === "decided" ? "success" : "accent"}
          />
          <span className="text-muted">
            {t("oversight.portalCases.appeal.filed", { date: date(c.appeal.filedOn) })}
          </span>
        </p>
      ) : null}
      {offer !== "none" ? (
        <div className="flex flex-wrap gap-2">
          {offer === "view" ? (
            <Button
              size="sm"
              variant="secondary"
              onPress={() => void navigate(`/portal/cases/${encodeURIComponent(c.caseId)}/appeal`)}
            >
              {t("oversight.portalCases.viewAppeal")}
            </Button>
          ) : (
            <Button size="sm" variant="primary" onPress={onFile}>
              {t(
                offer === "file" ? "oversight.portalCases.file" : "oversight.portalCases.fileLate",
              )}
            </Button>
          )}
        </div>
      ) : null}
    </li>
  );
}

/** The filing sheet for the case the address names, when an appeal may still be filed against it. */
function Filing({
  cases,
  caseId,
  onClose,
}: {
  cases: readonly PortalCase[];
  caseId: string | null;
  onClose: () => void;
}) {
  const target = cases.find((c) => c.caseId === caseId);
  const offer = target ? appealOffer(target) : "none";
  if (!target || (offer !== "file" && offer !== "file_late")) return null;
  return <PortalAppealSheet portalCase={target} onClose={onClose} />;
}

export function PortalCasesScreen() {
  const { t } = useI18n();
  // The server pages the academy's cases; "Load more" asks for the next page with its cursor.
  const { state, paging } = useCursorList(
    "portal",
    "listPortalCases",
    {},
    { tableId: "portal-cases", getId: (c) => c.caseId },
  );
  const routeSheet = useRouteSheet();
  const open = routeSheet.sheet?.name === "portal-appeal" ? routeSheet.sheet : null;
  return (
    <PageShell variant="document">
      <PageHeader
        description={t("oversight.portalCases.subtitle")}
        title={t("oversight.portalCases.title")}
      />
      <QueryState query={state} rows={5}>
        {(cases) =>
          cases.length ? (
            <>
              <ul className="space-y-4">
                {cases.map((c) => (
                  <CaseCard
                    key={c.caseId}
                    c={c}
                    onFile={() => routeSheet.open("portal-appeal", null, c.caseId)}
                  />
                ))}
              </ul>
              <LoadMoreFoot bare paging={paging} />
              {open ? <Filing cases={cases} caseId={open.ref} onClose={routeSheet.close} /> : null}
            </>
          ) : (
            <Panel title={t("oversight.portalCases.title")}>
              <EmptyState
                title={t("oversight.portalCases.empty.title")}
                why={t("oversight.portalCases.empty.why")}
              />
            </Panel>
          )
        }
      </QueryState>
    </PageShell>
  );
}

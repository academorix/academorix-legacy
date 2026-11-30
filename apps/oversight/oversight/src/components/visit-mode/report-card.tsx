import type { OversightSession, ReviewFlag, VisitChecklist } from "@academorix/oversight-api";
import { holdsAPerson } from "@academorix/oversight-api/privacy";
import {
  flattenPages,
  useVisitReviews,
  useVisitTime,
  useVisitTimeline,
} from "@academorix/oversight-api/react";
import { CircleInfo, TriangleExclamation } from "@gravity-ui/icons";
import type { ReactNode } from "react";

import { StatusChip } from "@/components/kit-console/status-chip";
import { ActionLink } from "@/components/pressable/pressable";
import { useDuration } from "@/components/visit-mode/visit-timeline";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  integrityFactOf,
  REVIEW_SCAN_PAGE_SIZE,
  reportAudienceOf,
  reviewFactsOf,
  reviewLookupOf,
  showsIntegrity,
  showsReview,
  showsTime,
  timeFactsOfTime,
  timeFactsOfTimeline,
  type TimeFacts,
} from "@/functions/visit-report-card.function";

/*
 * What a closed visit's report card adds (wave 7): the integrity line the inspector gave, the time on site, and, for the
 * officials who review visits, what the app flagged and what the review decided. Facts and times, never a judgement of
 * the inspector or the academy; nothing here says where anyone was, and nothing names a person (a declaration that would
 * is not printed). The rules are in `lib/visit-report-card.ts`; who reads what is the server's own answer on the session.
 */

export function ReportCard({
  checklist,
  can,
}: {
  checklist: VisitChecklist;
  can: OversightSession["can"];
}) {
  const { t } = useI18n();
  const audience = reportAudienceOf(checklist.canAnswer, can);
  if (!showsIntegrity(audience) && !showsTime(audience) && !showsReview(audience)) return null;
  const id = checklist.inspection.id;
  return (
    <section
      aria-labelledby="report-card-title"
      className="space-y-4 rounded-surface bg-surface p-4 text-sm shadow-surface"
      data-testid="report-card"
    >
      <h2 className="type-section-title" id="report-card-title">
        {t("oversight.reportCard.title")}
      </h2>
      {showsIntegrity(audience) ? <IntegrityFact checklist={checklist} /> : null}
      {showsTime(audience) ? <TimeFact audience={audience} id={id} /> : null}
      {showsReview(audience) ? <ReviewFact id={id} /> : null}
    </section>
  );
}

function Fact({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <h3 className="font-medium">{title}</h3>
      <div className="text-muted">{children}</div>
    </div>
  );
}

function IntegrityFact({ checklist }: { checklist: VisitChecklist }) {
  const { t } = useI18n();
  const fact = integrityFactOf(checklist.report?.integrity, holdsAPerson);
  return (
    <Fact title={t("oversight.reportCard.integrity.title")}>
      {fact === null ? (
        t("oversight.reportCard.integrity.notAsked")
      ) : fact.kind === "none" ? (
        t("oversight.reportCard.integrity.none")
      ) : (
        <>
          <p>{t("oversight.reportCard.integrity.declared")}</p>
          {fact.declaration ? <p className="text-foreground">{fact.declaration}</p> : null}
        </>
      )}
    </Fact>
  );
}

function TimeFact({ audience, id }: { audience: { inspector: boolean }; id: string }) {
  // The inspector reads their own time; the office reads the timeline's analysis of it.
  return audience.inspector ? <InspectorTime id={id} /> : <OfficeTime id={id} />;
}

function InspectorTime({ id }: { id: string }) {
  const read = useVisitTime(id);
  return <TimeLines facts={read.data ? timeFactsOfTime(read.data) : null} />;
}

function OfficeTime({ id }: { id: string }) {
  const read = useVisitTimeline(id);
  return <TimeLines facts={read.data ? timeFactsOfTimeline(read.data.analysis) : null} />;
}

function TimeLines({ facts }: { facts: TimeFacts | null }) {
  const { t } = useI18n();
  const duration = useDuration();
  return (
    <Fact title={t("oversight.reportCard.time.title")}>
      {facts === null ? (
        t("oversight.reportCard.time.none")
      ) : (
        <>
          <p>{t("oversight.reportCard.time.onSite", { time: duration(facts.onSiteSeconds) })}</p>
          {facts.from && facts.to ? (
            <p>
              <bdi dir="ltr">
                {facts.from} – {facts.to}
              </bdi>
            </p>
          ) : null}
          {facts.outOfAppSeconds !== null ? (
            <p>{t("oversight.reportCard.time.away", { time: duration(facts.outOfAppSeconds) })}</p>
          ) : null}
        </>
      )}
    </Fact>
  );
}

function ReviewFact({ id }: { id: string }) {
  const { t } = useI18n();
  const { date } = useFmt();
  const timeline = useVisitTimeline(id);
  const reviews = useVisitReviews({ limit: REVIEW_SCAN_PAGE_SIZE });
  const rows = flattenPages(reviews.data);
  const lookup = reviewLookupOf({
    rows,
    inspectionId: id,
    hasMore: reviews.hasNextPage === true,
    pages: reviews.data?.pages.length ?? 0,
  });
  const found = lookup.state === "found" ? lookup.review : undefined;
  const facts = reviewFactsOf(found, timeline.data?.flags ?? []);
  return (
    <Fact title={t("oversight.reportCard.review.title")}>
      {facts.flags.length === 0 ? (
        <p>{t("oversight.reportCard.review.noFlags")}</p>
      ) : (
        <p className="flex flex-wrap gap-1.5">
          {facts.flags.map((flag: ReviewFlag) => (
            <StatusChip
              key={flag}
              icon={flag === "random_sample" ? CircleInfo : TriangleExclamation}
              label={t(`oversight.visitReviews.flag.${flag}`)}
              tone={flag === "random_sample" ? "default" : "warning"}
            />
          ))}
        </p>
      )}
      {facts.state === "decided" && facts.decision ? (
        <p>
          {t(`oversight.visitReviews.decision.${facts.decision}`)}
          {found?.decidedAt ? ` · ${date(found.decidedAt.slice(0, 10))}` : ""}
        </p>
      ) : facts.state === "waiting" ? (
        <p>{t("oversight.reportCard.review.waiting")}</p>
      ) : lookup.state === "none" ? (
        <p>{t("oversight.reportCard.review.none")}</p>
      ) : null}
      <ActionLink href="/inspections/reviews">{t("oversight.reportCard.review.open")}</ActionLink>
    </Fact>
  );
}

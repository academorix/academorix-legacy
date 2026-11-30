import type { PortalHome, PortalRequirement } from "@academorix/oversight-api";
import { usePortalHome } from "@academorix/oversight-api/react";
import { CircleCheck, CircleInfo, Clock, TriangleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import type { ComponentType, SVGProps } from "react";
import { useNavigate } from "react-router";

import { PremisesChip } from "@/components/academy-kit/academy-kit";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import {
  AsOfLine,
  BandChip,
  Fact,
  Facts,
  LicenceChip,
  Panel,
  QueryState,
  useLicenceLine,
} from "@/components/kit/kit";
import { KpiTile, KpiTiles } from "@/components/kpi/kpi";
import { ActionLink } from "@/components/pressable/pressable";
import { Ltr } from "@/components/public-layout/public-layout";
import { VerifiedMark } from "@/components/verified-mark/verified-mark";
import { useFmt } from "@/functions/format.function";
import { useI18n, type OversightI18nValue } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { usePublicContext, usePublicWords } from "@/functions/public.function";
import { useTextRef } from "@/functions/text-ref.function";
import { StatusChip as KitStatusChip } from "@/components/kit-console/status-chip";

/*
 * The free academy portal, home (design canvas, board PortalHome): what the authority asks of
 * an academy that does not run on Academorix. The next quarterly report, the requirements with
 * their state, findings to answer, the licence, documents sent, and one quiet card about
 * Academorix. The portal opens as the sample academy's owner; it never asks for a child's name.
 */

type Translate = OversightI18nValue["t"];
type Sentence = ReturnType<typeof useTextRef>;
type Icon = ComponentType<SVGProps<SVGSVGElement>>;
type PortalStatus = PortalRequirement["status"] | "accepted";

const STATUS: Record<PortalStatus, { tone: "success" | "warning" | "default"; icon: Icon }> = {
  needs_you: { tone: "warning", icon: TriangleExclamation },
  in_review: { tone: "default", icon: Clock },
  self_declared: { tone: "default", icon: CircleInfo },
  approved: { tone: "success", icon: CircleCheck },
  accepted: { tone: "success", icon: CircleCheck },
};

/** Where Academorix itself is described. The one address in the app that is not an authority's. */
const ACADEMORIX_URL = "https://academorix.com";

function StatusChip({ status }: { status: PortalStatus }) {
  const { td } = useI18n();
  return (
    <KitStatusChip
      icon={STATUS[status].icon}
      label={td(`oversight.portal.status.${status}`, status)}
      tone={STATUS[status].tone}
    />
  );
}

function NextReport({ home }: { home: PortalHome }) {
  const { t } = useI18n();
  const { date, time } = useFmt();
  const navigate = useNavigate();
  const context = usePublicContext();
  const words = usePublicWords(context);
  const { nextReport: next, lastReport: last } = home;
  return (
    <Panel
      aside={
        next.status === "open" ? (
          <KitStatusChip
            icon={Clock}
            label={t("oversight.portal.next.open", { days: next.daysLeft })}
            tone="warning"
          />
        ) : (
          <KitStatusChip
            icon={CircleCheck}
            label={t("oversight.portal.next.inReview")}
            tone="success"
          />
        )
      }
      title={t("oversight.portal.next.title")}
    >
      <div className="space-y-3">
        <p>
          <span className="text-lg font-semibold">{words.period(next.period)}</span>{" "}
          <span className="text-muted">
            · {t("oversight.portal.next.due", { date: date(next.dueOn) })}
          </span>
        </p>
        {next.sent ? (
          <p className="text-sm">
            {t("oversight.portal.next.sent", {
              date: date(next.sent.at),
              time: time(next.sent.at),
              name: next.sent.signedBy,
            })}{" "}
            <Ltr className="font-medium">{next.sent.reference}</Ltr>
          </p>
        ) : (
          <p className="max-w-prose text-sm text-muted">{t("oversight.portal.next.body")}</p>
        )}
        <Button
          className="min-h-11"
          variant={next.status === "open" ? "primary" : "secondary"}
          onPress={() => void navigate("/portal/report")}
        >
          {t(
            next.status === "open"
              ? "oversight.portal.next.start"
              : "oversight.portal.next.correct",
          )}
        </Button>
        <p className="border-t border-separator pt-3 text-sm text-muted">
          {last.acceptedOn
            ? t("oversight.portal.next.last", {
                period: words.period(last.period),
                sent: date(last.sentOn),
                authority: words.authority,
                accepted: date(last.acceptedOn),
              })
            : t("oversight.portal.next.lastWaiting", {
                period: words.period(last.period),
                sent: date(last.sentOn),
              })}
        </p>
      </div>
    </Panel>
  );
}

/** The requirements table's columns. Module-level: its cells are not components defined during render. */
function requirementColumns(
  t: Translate,
  td: OversightI18nValue["td"],
  sentence: Sentence,
): SummaryColumn<PortalRequirement>[] {
  const nameOf = (item: PortalRequirement) =>
    td(`oversight.standard.${item.standardKey}`, item.standardKey);
  return [
    {
      id: "requirement",
      header: t("oversight.portal.requirements.col.requirement"),
      cell: (item) => (
        <span className="block min-w-40">
          <span className="block font-medium">{nameOf(item)}</span>
          <span className="block text-xs font-normal text-muted">
            {td(`oversight.pillar.${item.pillar}`, item.pillar)}
          </span>
        </span>
      ),
    },
    {
      id: "status",
      header: t("oversight.portal.requirements.col.status"),
      cell: (item) => <StatusChip status={item.status} />,
    },
    {
      id: "needs",
      header: t("oversight.portal.requirements.col.needs"),
      cell: (item) => {
        const action = item.action
          ? td(`oversight.portal.action.${item.action}`, item.action)
          : null;
        return (
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 flex-1">
              {sentence("oversight.portalDetail.", item.detail)}
            </span>
            {action ? (
              <Button
                isDisabled
                aria-label={t("oversight.portal.action.label", {
                  action,
                  requirement: nameOf(item),
                })}
                size="sm"
                variant="secondary"
              >
                {action}
              </Button>
            ) : null}
          </span>
        );
      },
    },
  ];
}

function Requirements({ home }: { home: PortalHome }) {
  const { t, td } = useI18n();
  const { n } = useFmt();
  const context = usePublicContext();
  const words = usePublicWords(context);
  const sentence = useTextRef();
  const { requirements: r } = home;
  const columns = requirementColumns(t, td, sentence);
  return (
    <Panel title={t("oversight.portal.requirements.title", { authority: words.authority })}>
      <div className="space-y-4">
        <KpiTiles label={t("oversight.portal.requirements.title", { authority: words.authority })}>
          <KpiTile label={t("oversight.portal.requirements.all")} value={n(r.total)} />
          <KpiTile label={t("oversight.portal.status.needs_you")} value={n(r.needsYou)} />
          <KpiTile label={t("oversight.portal.status.in_review")} value={n(r.inReview)} />
          <KpiTile label={t("oversight.portal.status.self_declared")} value={n(r.selfDeclared)} />
        </KpiTiles>
        <SummaryTable
          caption={t("oversight.portal.requirements.title", { authority: words.authority })}
          columns={columns}
          getRowId={(item) => item.standardKey}
          minWidth={560}
          rows={r.items}
        />
        <p className="text-sm text-muted">
          {t("oversight.portal.requirements.showing", {
            shown: n(r.items.length),
            total: n(r.total),
            version: r.packVersion,
          })}{" "}
          · {t("oversight.portal.requirements.actionNote")}
        </p>
      </div>
    </Panel>
  );
}

function Home({ home }: { home: PortalHome }) {
  const { t, td, text, band } = useI18n();
  const { n, date, list } = useFmt();
  const names = useNames();
  const context = usePublicContext();
  const words = usePublicWords(context);
  const sentence = useTextRef();
  const licenceLine = useLicenceLine();
  const { academy } = home;

  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <h1 className="type-page-title">{text(academy.name)}</h1>
        <p className="text-muted">
          {names.area(academy.areaId)} ·{" "}
          {list(academy.sports.map((s) => td(`oversight.sport.${s}`, s)))} ·{" "}
          {t("oversight.drawer.branches", { count: academy.branches })} ·{" "}
          {t("oversight.portal.through")}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <LicenceChip status={academy.licence.status} />
          <span className="text-sm">{licenceLine(academy.licence)}</span>
          <BandChip band={academy.band} score={academy.score} />
          {home.owner.verified ? (
            <span className="inline-flex items-center gap-1.5 text-sm text-muted">
              <VerifiedMark size="md" />
              {t("oversight.portal.ownerVerified")}
            </span>
          ) : null}
        </div>
      </header>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-5">
          <NextReport home={home} />
          <Requirements home={home} />
          {home.academorixNote ? (
            <section className="rounded-surface border border-separator p-4 sm:p-5">
              <h2 className="font-semibold">{t("oversight.portal.note.title")}</h2>
              <p className="mt-1 max-w-prose text-sm text-muted">
                {t("oversight.portal.note.body", { authority: words.authority })}
              </p>
              <ActionLink newTab className="mt-2" href={ACADEMORIX_URL}>
                {t("oversight.portal.note.link")}
              </ActionLink>
            </section>
          ) : null}
        </div>

        <div className="space-y-5">
          <Panel
            aside={<AsOfLine at={home.workedOutAt} />}
            title={t("oversight.portal.score.title")}
          >
            <div className="space-y-2">
              <p className="flex flex-wrap items-baseline gap-x-3">
                <span className="type-figure text-4xl leading-none">
                  {academy.score === null ? t("oversight.portal.score.none") : n(academy.score)}
                </span>
                <span className="font-medium">{band(academy.band)}</span>
              </p>
              <p className="text-sm text-muted">
                {t("oversight.portal.score.selfDeclared", {
                  count: academy.selfDeclared,
                  authority: words.authority,
                })}
              </p>
            </div>
          </Panel>

          <Panel
            aside={<span className="text-sm text-muted">{n(home.findings.length)}</span>}
            title={t("oversight.portal.findings.title")}
          >
            {home.findings.length ? (
              <ul className="divide-y divide-separator">
                {home.findings.map((f) => (
                  <li key={f.id} className="space-y-1 py-2 first:pt-0 last:pb-0">
                    <p className="flex flex-wrap items-center gap-2">
                      <KitStatusChip
                        icon={f.severity === "minor" ? CircleInfo : TriangleExclamation}
                        label={t(`oversight.finding.severity.${f.severity}`)}
                        tone={f.severity === "minor" ? "default" : "danger"}
                      />
                      <span className="font-medium">
                        {sentence("oversight.portalFinding.", f.title)}
                      </span>
                    </p>
                    <p className="text-sm text-muted">
                      {t("oversight.portal.findings.line", {
                        branch: text(f.branch),
                        date: date(f.inspectionDate),
                        replyBy: date(f.replyBy),
                      })}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">{t("oversight.portal.findings.none")}</p>
            )}
          </Panel>

          <Panel title={t("oversight.portal.licence.title")}>
            <Facts>
              <Fact label={t("oversight.public.academy.status")}>
                <LicenceChip status={academy.licence.status} />
              </Fact>
              <Fact label={t("oversight.public.card.number")}>
                <Ltr>{academy.licence.number}</Ltr>
              </Fact>
              {academy.licence.validTo ? (
                <Fact label={t("oversight.public.academy.validTo")}>
                  {date(academy.licence.validTo)}
                </Fact>
              ) : null}
              <Fact label={t("oversight.portal.licence.renewal")}>
                {t("oversight.portal.licence.renewalOpens", {
                  date: date(home.licence.renewalOpens),
                })}
              </Fact>
            </Facts>
            <h3 className="mt-4 mb-1 text-sm font-semibold">
              {t("oversight.public.academy.branches")}
            </h3>
            <ul className="space-y-1.5 text-sm">
              {home.licence.branches.map((b) => (
                <li
                  key={text(b.name)}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <span>{text(b.name)}</span>
                  <PremisesChip status={b.premises} />
                </li>
              ))}
            </ul>
            <ActionLink className="mt-2" href={`/register/${academy.registerSlug}`}>
              {t("oversight.portal.licence.public")}
            </ActionLink>
          </Panel>

          <Panel title={t("oversight.portal.documents.title")}>
            <ul className="divide-y divide-separator">
              {home.documents.map((d) => (
                <li
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      {td(`oversight.portalDocument.${d.titleKey}`, d.titleKey)}
                      {d.branch ? `, ${text(d.branch)}` : ""}
                    </p>
                    <p className="text-sm text-muted">{date(d.sentOn)}</p>
                  </div>
                  <StatusChip status={d.status} />
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}

export function PortalHomeScreen() {
  const home = usePortalHome();
  return (
    <QueryState query={home} rows={8}>
      {(data) => <Home home={data} />}
    </QueryState>
  );
}

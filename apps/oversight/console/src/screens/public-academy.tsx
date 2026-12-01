import { isApiError, type PublicRegisterEntry } from "@academorix/oversight-api";
import { useRegisterEntry } from "@academorix/oversight-api/react";
import { ArrowLeft, CircleCheck, CircleExclamation, TriangleExclamation } from "@gravity-ui/icons";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { Button, Disclosure } from "@heroui/react";
import type { ComponentType, ReactNode, SVGProps } from "react";
import { useNavigate, useParams } from "react-router";

import { AuthorityMark } from "@/components/authority-mark/authority-mark";
import { PremisesChip } from "@/components/academy-kit/academy-kit";
import { SummaryTable } from "@/components/kit-console/summary-table";
import {
  BandChip,
  Fact,
  Facts,
  LicenceChip,
  Loading,
  LoadError,
  Panel,
} from "@/components/kit/kit";
import { LazyOversightMap } from "@/components/map";
import { Notice } from "@/components/notice/notice";
import { ActionLink } from "@/components/pressable/pressable";
import { Ltr } from "@/components/public-layout/public-layout";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { isDemo } from "@/functions/mode.function";
import { useNames } from "@/functions/names.function";
import { usePublicContext, usePublicWords } from "@/functions/public.function";
import { useTextRef } from "@/functions/text-ref.function";

import { usePublicLicenceLine } from "./public-register";

/*
 * One academy on the public register (design canvas, boards PubAcademy and PubPhoneAr). Level A
 * only: the licence, the band as a word, statements about people (never a name or a number of
 * staff), branches as places, final inspection reports. "Worried about something?" puts the
 * profile's emergency numbers first; nothing is sent from the demo, and the page says so.
 */

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/** A statement about the academy's people: an icon and words, never a name or a number. */
function Statement({
  icon: Glyph,
  met,
  title,
  children,
}: {
  icon: Icon;
  met: boolean;
  title: string;
  children?: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3">
      <Glyph
        aria-hidden
        className={`mt-1 size-5 shrink-0 ${met ? "text-success" : "text-warning"}`}
      />
      <div className="min-w-0">
        <p className="font-medium">{title}</p>
        {children ? <p className="text-sm text-muted">{children}</p> : null}
      </div>
    </li>
  );
}

function Worried({ entry }: { entry: PublicRegisterEntry }) {
  const { t, text } = useI18n();
  const context = usePublicContext();
  const words = usePublicWords(context);
  return (
    <section
      aria-labelledby="concern-title"
      className="scroll-mt-4 space-y-3 rounded-surface bg-surface p-4 shadow-surface sm:p-5"
      id="concern"
      tabIndex={-1}
    >
      <h2 className="type-section-title" id="concern-title">
        {t("oversight.public.academy.worried.title")}
      </h2>
      <Notice kind="danger" role="note" title={t("oversight.public.danger.ask")}>
        <ul aria-label={t("oversight.public.danger.numbers")} className="space-y-1">
          {context.emergencyNumbers.map((e) => (
            <li key={e.number}>
              {t("oversight.public.danger.call")}{" "}
              <b className="text-lg font-semibold">
                <Ltr>{e.number}</Ltr>
              </b>{" "}
              ({text(e.label)})
            </li>
          ))}
        </ul>
        {entry.people.safeguardingLeadNamed ? (
          <p className="mt-1">{t("oversight.public.academy.worried.then")}</p>
        ) : null}
      </Notice>
      <div className="space-y-1.5 text-sm">
        <h3 className="font-semibold">{t("oversight.public.academy.report")}</h3>
        <p>
          {t("oversight.public.academy.worried.tell", {
            authority: words.authority,
            days: context.contact.replyWithinWorkingDays,
          })}
        </p>
        <p>
          {t("oversight.public.academy.worried.call", { authority: words.authority })}{" "}
          <b className="font-semibold">
            <Ltr>{context.contact.phone}</Ltr>
          </b>
          , {words.hours}.
        </p>
        <p>
          {t("oversight.public.academy.worried.write")} <Ltr>{context.contact.email}</Ltr>
        </p>
      </div>
      {isDemo && context.environment === "beta" ? (
        <Notice kind="info" title={t("oversight.demo.worriedNotice")} />
      ) : null}
    </section>
  );
}

function Standards({ entry }: { entry: PublicRegisterEntry }) {
  const { t, band, format } = useI18n();
  const { date } = useFmt();
  const context = usePublicContext();
  const words = usePublicWords(context);
  const sentence = useTextRef();
  const { standards } = entry;
  const authority = words.authority;
  // Before the authority's first full cycle no result arrives: the panel says when they start.
  if (!standards)
    return (
      <Panel title={t("oversight.public.academy.standards")}>
        <p className="font-semibold">{t("oversight.public.firstCycle.title")}</p>
        <p className="mt-1 text-sm text-muted">
          {context.standardsResults.shown
            ? null
            : t("oversight.public.firstCycle.body", {
                authority,
                date: date(context.standardsResults.from),
              })}
        </p>
      </Panel>
    );
  const means =
    standards.band === "meets"
      ? t("oversight.public.academy.means.meets", { authority })
      : standards.band === "improving"
        ? t("oversight.public.academy.means.improving", { authority })
        : standards.band === "below"
          ? t("oversight.public.academy.means.below", { authority })
          : standards.band === "provisional"
            ? t("oversight.public.academy.means.provisional", { authority })
            : t("oversight.public.academy.means.none", { authority });
  return (
    <Panel title={t("oversight.public.academy.standards")}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <BandChip band={standards.band} />
          {standards.period && standards.publishedOn ? (
            <span className="text-sm text-muted">
              {t("oversight.public.academy.result", {
                period: words.period(standards.period),
                date: date(standards.publishedOn),
              })}
            </span>
          ) : null}
        </div>
        {standards.changed ? (
          <Notice
            kind="warning"
            title={t("oversight.public.academy.changed", {
              date: date(standards.changed.on),
              from: band(standards.changed.from),
            })}
          >
            {sentence("oversight.registerChange.", standards.changed.reason, { authority })}
          </Notice>
        ) : null}
        {entry.conditions.length ? (
          <div className="text-sm">
            <h3 className="font-semibold">{t("oversight.public.academy.conditions")}</h3>
            <ul className="list-disc ps-5">
              {entry.conditions.map((c) => (
                <li key={c.key}>{sentence("oversight.licenceCondition.", c)}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <Disclosure className="rounded-surface border border-separator">
          <Disclosure.Heading>
            <Disclosure.Trigger className="flex min-h-11 w-full items-center gap-3 rounded-surface px-3 py-2 text-start font-medium">
              <Disclosure.Indicator className="ms-0 shrink-0" />
              {t("oversight.public.academy.whatMeans")}
            </Disclosure.Trigger>
          </Disclosure.Heading>
          <Disclosure.Content>
            <Disclosure.Body className="space-y-2 px-3 pt-0 pb-3 text-sm">
              <p>{means}</p>
              <p className="text-muted">
                {t("oversight.public.academy.means.general", {
                  authority,
                  meets: band("meets"),
                  improving: band("improving"),
                  below: band("below"),
                  provisional: band("provisional"),
                  month: format.date(`${standards.nextDue}-01`, { month: "long", year: "numeric" }),
                })}
              </p>
            </Disclosure.Body>
          </Disclosure.Content>
        </Disclosure>
      </div>
    </Panel>
  );
}

function Entry({ entry }: { entry: PublicRegisterEntry }) {
  const { t, td, text, band } = useI18n();
  const { n, date, time, list } = useFmt();
  const names = useNames();
  const navigate = useNavigate();
  const context = usePublicContext();
  const words = usePublicWords(context);
  const licenceLine = usePublicLicenceLine();
  const authority = words.authority;
  const sport = (s: string) => td(`oversight.sport.${s}`, s);
  const { people, measure } = entry;

  const toConcern = () => {
    const target = document.getElementById("concern");
    target?.scrollIntoView();
    target?.focus({ preventScroll: true });
  };

  return (
    <div className="space-y-5">
      <Button
        className="-ms-2 min-h-11"
        size="sm"
        variant="ghost"
        onPress={() => void navigate("/register")}
      >
        <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
        {t("oversight.public.academy.back")}
      </Button>

      <header className="space-y-3">
        <div className="space-y-1">
          <h1 className="type-page-title">{text(entry.name)}</h1>
          <p className="text-muted">
            {list(entry.sports.map(sport))} · {list(entry.areaIds.map(names.area))} ·{" "}
            {t("oversight.drawer.branches", { count: entry.branches })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <LicenceChip status={entry.licence.status} />
          <span className="text-sm">{licenceLine(entry.licence)}</span>
          {entry.band ? <BandChip band={entry.band} /> : null}
        </div>
        <p className="text-sm text-muted">
          {t("oversight.public.updated", {
            date: date(entry.updatedAt),
            time: time(entry.updatedAt),
          })}
        </p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Button className="min-h-11" variant="secondary" onPress={toConcern}>
            {t("oversight.public.academy.report")}
          </Button>
          {entry.website ? (
            <ActionLink newTab href={entry.website}>
              {t("oversight.public.academy.website")}
            </ActionLink>
          ) : null}
        </div>
      </header>

      {measure ? (
        <Notice
          kind="warning"
          role="note"
          title={t("oversight.public.academy.measure.title", { date: date(measure.until) })}
        >
          <span className="block">
            {t("oversight.public.academy.measure.body", { date: date(measure.until) })}
          </span>
          {measure.appeal.inProgress && measure.appeal.decisionBy ? (
            <span className="block">
              {t("oversight.public.academy.measure.appeal", {
                authority,
                date: date(measure.appeal.decisionBy),
              })}
            </span>
          ) : null}
          <span className="block">
            {t("oversight.public.academy.measure.reason", {
              standard: td(`oversight.standard.${measure.standardKey}`, measure.standardKey),
              date: date(measure.notMetOn),
            })}
          </span>
        </Notice>
      ) : null}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-5">
          <Standards entry={entry} />

          <Panel title={t("oversight.public.academy.people")}>
            <ul className="space-y-3">
              {people.safeguardingLeadNamed ? (
                <Statement met icon={CircleCheck} title={t("oversight.public.academy.lead.yes")}>
                  {t("oversight.public.academy.lead.yesBody", { authority })}
                </Statement>
              ) : (
                <Statement
                  icon={TriangleExclamation}
                  met={false}
                  title={t("oversight.public.academy.lead.no")}
                >
                  {t("oversight.public.academy.lead.noBody", { authority })}
                </Statement>
              )}
              {people.backgroundChecks === "valid_for_all" ? (
                <Statement
                  met
                  icon={CircleCheck}
                  title={t("oversight.public.academy.checks.valid")}
                >
                  {t("oversight.public.academy.checks.validBody")}
                </Statement>
              ) : (
                <Statement
                  icon={CircleExclamation}
                  met={false}
                  title={t("oversight.public.academy.checks.notMet")}
                >
                  {t("oversight.public.academy.checks.notMetBody", { authority })}
                </Statement>
              )}
              {people.credentials === "valid" ? (
                <Statement
                  met
                  icon={CircleCheck}
                  title={t("oversight.public.academy.credentials.valid")}
                />
              ) : (
                <Statement
                  met
                  icon={CircleCheck}
                  title={t("oversight.public.academy.credentials.renewal")}
                >
                  {t("oversight.public.academy.credentials.renewalBody")}
                </Statement>
              )}
            </ul>
            <p className="mt-4 text-sm text-muted">
              {t("oversight.public.academy.peopleNote", { authority })}
            </p>
          </Panel>

          <Panel title={t("oversight.public.academy.branches")}>
            <div className="space-y-4">
              <div className="h-64 overflow-hidden rounded-surface">
                <LazyOversightMap
                  ariaLabel={t("oversight.public.academy.branchesMap")}
                  pins={entry.branchList.map((b) => ({
                    id: b.id,
                    at: b.at,
                    kind: "branch" as const,
                    band: entry.band ?? undefined,
                    label: t("oversight.public.results.pin", {
                      name: text(b.name),
                      area: names.area(b.areaId),
                    }),
                  }))}
                  view={{ centre: entry.branchList[0]?.at ?? context.profile.map.centre, zoom: 9 }}
                />
              </div>
              <ol className="divide-y divide-separator">
                {entry.branchList.map((b, i) => (
                  <li key={b.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-3">
                    <span
                      aria-hidden
                      className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-tertiary text-xs font-semibold"
                    >
                      {n(i + 1)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{text(b.name)}</p>
                      <p className="text-sm text-muted">
                        {names.area(b.areaId)} · {list(b.sports.map(sport))}
                      </p>
                    </div>
                    <PremisesChip status={b.premises} />
                  </li>
                ))}
              </ol>
            </div>
          </Panel>

          <Panel title={t("oversight.public.academy.inspections")}>
            {entry.inspections.length ? (
              <SummaryTable
                caption={t("oversight.public.academy.inspections")}
                columns={[
                  {
                    id: "date",
                    header: t("oversight.public.academy.col.date"),
                    cell: (v) => date(v.date),
                  },
                  {
                    id: "kind",
                    header: t("oversight.public.academy.col.kind"),
                    cell: (v) => td(`oversight.visit.kind.${v.kind}`, v.kind),
                  },
                  {
                    id: "result",
                    header: t("oversight.public.academy.col.result"),
                    cell: (v) => td(`oversight.publicResult.${v.result}`, v.result),
                  },
                ]}
                getRowId={(v) => `${v.date}:${v.kind}`}
                minWidth={360}
                rows={entry.inspections}
              />
            ) : (
              <p className="text-sm">{t("oversight.public.card.noInspection")}</p>
            )}
            <p className="mt-3 text-sm text-muted">
              {t("oversight.public.academy.inspectionsNote")}
            </p>
          </Panel>
        </div>

        {/* On a phone the numbers to call come first; on a wide screen they head the side column. */}
        <div className="contents lg:block lg:space-y-5">
          <div className="order-first lg:order-none">
            <Worried entry={entry} />
          </div>
          <div className="space-y-5">
            <Panel title={t("oversight.public.academy.licence")}>
              <Facts>
                <Fact label={t("oversight.public.academy.status")}>
                  <LicenceChip status={entry.licence.status} />
                </Fact>
                <Fact label={t("oversight.drawer.licenceNumber")}>
                  <Ltr>{entry.licence.number}</Ltr>
                </Fact>
                {entry.licence.validTo ? (
                  <Fact label={t("oversight.public.academy.validTo")}>
                    {date(entry.licence.validTo)}
                  </Fact>
                ) : null}
                {entry.licence.pausedUntil ? (
                  <Fact label={t("oversight.public.academy.pausedUntil")}>
                    {date(entry.licence.pausedUntil)}
                  </Fact>
                ) : null}
                <Fact label={t("oversight.public.academy.first")}>
                  <Ltr>{entry.firstLicensedYear}</Ltr>
                </Fact>
                <Fact label={t("oversight.public.academy.by")}>{text(context.authority.name)}</Fact>
                <Fact label={t("oversight.public.academy.conditions")}>
                  {entry.conditions.length
                    ? n(entry.conditions.length)
                    : t("oversight.academy.none")}
                </Fact>
              </Facts>
            </Panel>

            <Panel title={t("oversight.public.academy.sportsAges")}>
              <Facts>
                {entry.sportsAges.map((s) => (
                  <Fact key={s.sport} label={sport(s.sport)}>
                    {t("oversight.public.academy.ages", { from: s.from, to: s.to })}
                  </Fact>
                ))}
              </Facts>
              {entry.website ? (
                <p className="mt-3 text-sm text-muted">{t("oversight.public.academy.times")}</p>
              ) : null}
            </Panel>

            {entry.badge && entry.band ? (
              <Panel title={t("oversight.public.academy.badge.title")}>
                <p className="text-sm text-muted">{t("oversight.public.academy.badge.body")}</p>
                <div className="mt-3 inline-flex items-center gap-2.5 rounded-surface border border-separator p-2.5 pe-3.5">
                  <AuthorityMark authority={context.authority} tone="brand" />
                  <div className="min-w-0 text-sm leading-tight">
                    <p className="font-semibold">
                      {t("oversight.public.academy.badge.line", {
                        name: text(context.authority.name),
                      })}
                    </p>
                    <p className="text-muted">
                      {band(entry.band)} · {t("oversight.public.academy.badge.check")}
                    </p>
                  </div>
                </div>
              </Panel>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

export function PublicAcademyScreen() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const context = usePublicContext();
  const words = usePublicWords(context);
  const { slug = "" } = useParams();
  const entry = useRegisterEntry(slug || null);

  if (entry.data === undefined) {
    // An academy that is not on the register and an unknown address read the same.
    if (entry.isError && isApiError(entry.error, "not_found"))
      return (
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Title>{t("oversight.public.empty.title")}</EmptyState.Title>
            <EmptyState.Description>
              {t("oversight.public.academy.notFound")} {t("oversight.public.empty.call")}{" "}
              <Ltr>{context.contact.phone}</Ltr> ({words.hours}).
            </EmptyState.Description>
          </EmptyState.Header>
          <EmptyState.Content>
            <Button
              className="min-h-11"
              variant="secondary"
              onPress={() => void navigate("/register")}
            >
              {t("oversight.public.footer.check")}
            </Button>
          </EmptyState.Content>
        </EmptyState>
      );
    if (entry.isError)
      return <LoadError error={entry.error} onRetry={() => void entry.refetch()} />;
    return <Loading rows={8} />;
  }
  return <Entry entry={entry.data} />;
}

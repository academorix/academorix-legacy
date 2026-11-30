import type {
  AuthorityLink,
  ShareDocument,
  ShareFigure,
  ShareOpening,
  ShareRequestRow,
  WhatWeShare,
} from "@academorix/oversight-api";
import {
  useAcceptAuthorityLink,
  useAuthorityLinks,
  useDeclineAuthorityLink,
  useIntentKey,
  useStopSharing,
  useWhatWeShare,
  useWithdrawRequestShare,
} from "@academorix/oversight-api/react";
import { ArrowDownToLine, Key, Lock } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { Segment } from "@heroui-pro/react/segment";
import { useState } from "react";
import { useSearchParams } from "react-router";

import {
  SidePerson,
  SideState,
  useAcademyLine,
  useAcademySideContext,
} from "@/components/academy-side-kit/academy-side-kit";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { Panel, PersonLine, QueryState } from "@/components/kit/kit";
import { ExportStatusSheet, useExportRun } from "@/components/export-run/export-run";
import { PageHeader } from "@/components/kit-console/page-header";
import { Notice } from "@/components/notice/notice";
import { OverlayConfirm, OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { ActionLink } from "@/components/pressable/pressable";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";

/*
 * The academy's side: what we share, and the links to authorities (design canvas, boards
 * AcWhatWeShare and AcLinkAccept). One tab per linked body: how the link began, what crosses by
 * level A to D, every figure shared each night (children's counts already cut before they
 * leave), the documents sent, the requests and every opening by an official: the authority sees
 * the same lists. A link starts only when the owner accepts it with "Confirm it's you" (a
 * passkey: a button in the demo); the one the licence requires cannot be stopped from here.
 */

function LinkFacts({ link }: { link: AuthorityLink }) {
  const { t, text, td } = useI18n();
  const { date, list } = useFmt();
  return (
    <div className="space-y-4">
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {link.acceptedBy ? (
          <div>
            <dt className="text-xs text-muted">{t("oversight.academySide.share.acceptedBy")}</dt>
            <dd className="mt-1">
              <SidePerson
                detail={t("oversight.academySide.share.acceptedOn", {
                  date: date(link.acceptedBy.on),
                })}
                person={link.acceptedBy.person}
              />
            </dd>
          </div>
        ) : null}
        <div>
          <dt className="text-xs text-muted">{t("oversight.academySide.share.basis")}</dt>
          <dd className="mt-1 text-sm">
            {link.basis ? text(link.basis) : t("oversight.academySide.share.basisChoice")}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t("oversight.academySide.share.how")}</dt>
          <dd className="mt-1 text-sm">{t("oversight.academySide.share.howValue")}</dd>
        </div>
        {link.scope.sports !== "all" ? (
          <div>
            <dt className="text-xs text-muted">{t("oversight.academySide.share.scope")}</dt>
            <dd className="mt-1 text-sm">
              {t("oversight.academySide.share.scopeValue", {
                sports: list(link.scope.sports.map((s) => td(`oversight.sport.${s}`, s))),
                branches: list(link.scope.branches.map((b) => text(b))),
              })}
            </dd>
          </div>
        ) : null}
      </dl>
      {link.required ? (
        <Notice
          kind="info"
          title={t("oversight.academySide.share.required", {
            basis: link.basis ? text(link.basis) : "",
          })}
        >
          {t("oversight.academySide.share.requiredBody")}
          {link.contact.phone ? (
            <>
              {" "}
              {t("oversight.academySide.share.questions", {
                office: link.contact.office ? text(link.contact.office) : "",
              })}{" "}
              <bdi dir="ltr">{link.contact.phone}</bdi>
            </>
          ) : null}
        </Notice>
      ) : null}
      <section aria-labelledby={`cross-${link.id}`} className="space-y-1.5">
        <h3 className="text-sm font-semibold" id={`cross-${link.id}`}>
          {t("oversight.academySide.share.crosses")}
        </h3>
        <ul className="space-y-1 text-sm">
          {link.crosses.map((level) => (
            <li key={level} className="flex gap-2">
              <span
                aria-hidden
                className="inline-grid size-5 shrink-0 place-items-center rounded-mark bg-surface-secondary text-xs font-semibold"
              >
                {level}
              </span>
              <span>
                <span className="sr-only">
                  {t("oversight.academySide.share.level", { level })}{" "}
                </span>
                {td(`oversight.academySide.share.level.${level}`, "", { minCount: "" })}
              </span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">{t("oversight.academySide.share.never")}</p>
      </section>
    </div>
  );
}

/*
 * The table cells that draw markup are components of their own, defined once here (a component defined
 * inside a screen is a new component on every render). Each cell reads its words and formats where it is drawn.
 */

function FigureValueCell({ figure }: { figure: ShareFigure }) {
  const { t } = useI18n();
  const line = useAcademyLine();
  return (
    <span>
      {line(figure.value)}
      {figure.children ? (
        <span className="sr-only"> ({t("oversight.academySide.share.children")})</span>
      ) : null}
    </span>
  );
}
const figureValueOf = (f: ShareFigure) => <FigureValueCell figure={f} />;

function DocumentSentCell({ document }: { document: ShareDocument }) {
  const { text } = useI18n();
  const { date } = useFmt();
  return (
    <span>
      {date(document.on)} · {text(document.by.name)}
    </span>
  );
}
const documentSentOf = (d: ShareDocument) => <DocumentSentCell document={d} />;

function DocumentStateCell({ document }: { document: ShareDocument }) {
  const { t, td } = useI18n();
  return (
    <SideState
      label={
        document.state === "expiring"
          ? t("oversight.academySide.share.doc.expiring", { days: document.expiresInDays ?? 0 })
          : td(`oversight.academySide.share.doc.${document.state}`, "")
      }
      tone={document.state === "approved" ? "done" : "waiting"}
    />
  );
}
const documentStateOf = (d: ShareDocument) => <DocumentStateCell document={d} />;

function OpeningOfficialCell({ opening }: { opening: ShareOpening }) {
  const { text, td } = useI18n();
  return (
    <span className="block min-w-0">
      <PersonLine person={opening.official} />
      <span className="block text-xs font-normal text-muted">
        {td(`oversight.role.${opening.official.role}`, opening.official.role)}
        {opening.official.office ? `, ${text(opening.official.office)}` : ""}
      </span>
    </span>
  );
}
const openingOfficialOf = (o: ShareOpening) => <OpeningOfficialCell opening={o} />;

function FiguresTable({ share }: { share: WhatWeShare }) {
  const { t, td } = useI18n();
  const { n } = useFmt();
  if (share.figures.shown.length === 0) return null;
  const columns: SummaryColumn<ShareFigure>[] = [
    {
      id: "figure",
      header: t("oversight.academySide.share.col.figure"),
      cell: (f) => td(`oversight.academySide.share.figure.${f.key}`, ""),
    },
    {
      id: "value",
      header: t("oversight.academySide.share.col.value"),
      cell: figureValueOf,
    },
    {
      id: "sent",
      header: t("oversight.academySide.share.col.sent"),
      cell: (f) => t("oversight.academySide.share.sentAt", { time: f.sentAt }),
    },
  ];
  return (
    <Panel
      aside={
        <span className="text-xs text-muted">
          {t("oversight.academySide.share.shown", {
            shown: n(share.figures.shown.length),
            total: n(share.figures.total),
          })}
        </span>
      }
      title={t("oversight.academySide.share.figures", { count: n(share.figures.total) })}
    >
      <SummaryTable
        caption={t("oversight.academySide.share.figures", { count: n(share.figures.total) })}
        columns={columns}
        getRowId={(f) => f.key}
        minWidth={560}
        rows={share.figures.shown}
      />
      <p className="mt-2 text-xs text-muted">{t("oversight.academySide.share.cut")}</p>
    </Panel>
  );
}

function DocumentsTable({ share }: { share: WhatWeShare }) {
  const { t } = useI18n();
  const line = useAcademyLine();
  const { n } = useFmt();
  if (share.documents.shown.length === 0) return null;
  const columns: SummaryColumn<ShareDocument>[] = [
    {
      id: "document",
      header: t("oversight.academySide.share.col.document"),
      cell: (d) => line(d.title),
    },
    {
      id: "sent",
      header: t("oversight.academySide.share.col.sentBy"),
      cell: documentSentOf,
    },
    {
      id: "state",
      header: t("oversight.academySide.share.col.state"),
      cell: documentStateOf,
    },
  ];
  return (
    <Panel
      aside={
        <span className="text-xs text-muted">
          {t("oversight.academySide.share.shown", {
            shown: n(share.documents.shown.length),
            total: n(share.documents.total),
          })}
        </span>
      }
      title={t("oversight.academySide.share.documents", { count: n(share.documents.total) })}
    >
      <SummaryTable
        caption={t("oversight.academySide.share.documents", { count: n(share.documents.total) })}
        columns={columns}
        getRowId={(d) => d.id}
        minWidth={520}
        rows={share.documents.shown}
      />
    </Panel>
  );
}

function RequestsList({ requests }: { requests: readonly ShareRequestRow[] }) {
  const { t, text, td } = useI18n();
  const line = useAcademyLine();
  const { date, time } = useFmt();
  const withdraw = useWithdrawRequestShare();
  // A refusal that named a wait is counted down and the action waits for it.
  const wait = useRetryAfter(withdraw.error);
  // One intent per decision: a retry after a lost answer replays the first attempt.
  const withdrawKey = useIntentKey();
  const [asking, setAsking] = useState<string | null>(null);
  if (requests.length === 0) return null;
  return (
    <Panel title={t("oversight.academySide.share.requests", { count: requests.length })}>
      <RateLimitNotice error={withdraw.error} />
      <ul className="divide-y divide-separator">
        {requests.map((r) => (
          <li
            key={r.id}
            className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0"
          >
            <div className="min-w-0 space-y-1">
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <bdi className="font-mono" dir="ltr">
                  {r.id}
                </bdi>
                <SideState
                  label={td(`oversight.academySide.share.request.${r.state}`, "")}
                  tone={
                    r.state === "shared"
                      ? "done"
                      : r.state === "waiting"
                        ? "waiting"
                        : r.state === "refused"
                          ? "problem"
                          : "quiet"
                  }
                />
              </p>
              <p className="text-sm">
                {t("oversight.academySide.share.request.line", {
                  what: line(r.line),
                })}
              </p>
              {r.sharedBy && r.sharedAt ? (
                <p className="text-xs text-muted">
                  {t("oversight.academySide.share.request.sharedBy", {
                    name: text(r.sharedBy.name),
                    date: date(r.sharedAt),
                    time: time(r.sharedAt),
                  })}
                  {r.readableUntil
                    ? ` · ${t("oversight.academySide.share.request.until", { date: date(r.readableUntil) })}`
                    : ""}
                  {r.familyTold ? ` · ${t("oversight.academySide.share.request.told")}` : ""}
                </p>
              ) : null}
              <p className="text-xs text-muted">
                <PersonLine
                  detail={t("oversight.academySide.share.request.askedBy")}
                  person={r.askedBy}
                />
                {r.approvedBy ? (
                  <>
                    {" · "}
                    <PersonLine
                      detail={t("oversight.academySide.share.request.approvedBy")}
                      person={r.approvedBy}
                    />
                  </>
                ) : null}
              </p>
            </div>
            {r.can.withdraw ? (
              <Button
                isDisabled={wait.waiting}
                size="sm"
                variant="secondary"
                onPress={() => setAsking(r.id)}
              >
                {t("oversight.academySide.share.withdraw")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      <OverlayConfirm
        body={t("oversight.academySide.share.withdraw.body")}
        confirmLabel={t("oversight.academySide.share.withdraw")}
        isOpen={asking !== null}
        isPending={withdraw.isPending}
        title={t("oversight.academySide.share.withdraw.title", { id: asking ?? "" })}
        tone="danger"
        onCancel={() => setAsking(null)}
        onConfirm={() =>
          withdraw.mutate(
            { requestId: asking ?? "" },
            {
              intentKey: withdrawKey,
              onSuccess: () => {
                setAsking(null);
                notify.success(t("oversight.academySide.share.withdraw.done"));
              },
              onError: () => {
                setAsking(null);
                notify.error(t("oversight.state.error.title"));
              },
            },
          )
        }
      />
    </Panel>
  );
}

function OpeningsTable({ share }: { share: WhatWeShare }) {
  const { t } = useI18n();
  const line = useAcademyLine();
  const { date, time, n } = useFmt();
  // The whole log is made by the server (the academy's own export): the page shows the first lines, the file holds every one.
  const exporting = useExportRun(
    "academy_openings",
    t("oversight.report.academy_openings.title"),
    "academy",
  );
  if (share.openings.shown.length === 0) return null;
  const when = (o: ShareOpening) => `${date(o.at)} ${time(o.at)}`;
  const columns: SummaryColumn<ShareOpening>[] = [
    {
      id: "official",
      header: t("oversight.academySide.share.col.official"),
      cell: openingOfficialOf,
    },
    { id: "when", header: t("oversight.academySide.share.col.when"), cell: (o) => when(o) },
    {
      id: "what",
      header: t("oversight.academySide.share.col.what"),
      cell: (o) => line(o.what),
    },
    {
      id: "reason",
      header: t("oversight.academySide.share.col.reason"),
      cell: (o) => line(o.reason),
    },
  ];
  return (
    <Panel
      aside={
        <Button
          isPending={exporting.isPending}
          size="sm"
          variant="secondary"
          onPress={() =>
            exporting.start("csv", {
              filters: share.link.id ? { linkId: share.link.id } : undefined,
            })
          }
        >
          <ArrowDownToLine aria-hidden className="size-4" />
          {t("oversight.academySide.share.export")}
        </Button>
      }
      title={t("oversight.academySide.share.openings", { count: n(share.openings.total) })}
    >
      <SummaryTable
        caption={t("oversight.academySide.share.openings", { count: n(share.openings.total) })}
        columns={columns}
        getRowId={(o) => o.id}
        minWidth={680}
        rows={share.openings.shown}
      />
      <p className="mt-2 text-xs text-muted">
        {t("oversight.academySide.share.openingsNote", {
          shown: n(share.openings.shown.length),
          total: n(share.openings.total),
        })}
      </p>
      <p className="text-xs text-muted">{t("oversight.academySide.share.exportWhole")}</p>
      <ExportStatusSheet run={exporting} />
    </Panel>
  );
}

function ShareBody({ share }: { share: WhatWeShare }) {
  const { t, text, td } = useI18n();
  const stop = useStopSharing();
  // A refusal that named a wait is counted down and the action waits for it.
  const wait = useRetryAfter(stop.error);
  // One intent per decision: a retry after a lost answer replays the first attempt.
  const stopKey = useIntentKey();
  const [stopping, setStopping] = useState(false);
  const { link } = share;
  if (link.state !== "linked")
    return (
      <Notice kind="warning" title={td(`oversight.academySide.links.state.${link.state}`, "")}>
        {t("oversight.academySide.share.notLinked", { name: text(link.name) })}{" "}
        <ActionLink href="/academy-side/links">{t("oversight.academySide.nav.links")}</ActionLink>
      </Notice>
    );
  return (
    <div className="space-y-4">
      <Panel title={text(link.name)}>
        <LinkFacts link={link} />
        {link.can.stop ? (
          <div className="mt-4 space-y-3 border-t border-separator pt-3">
            <RateLimitNotice error={stop.error} />
            <Button
              isDisabled={wait.waiting}
              size="sm"
              variant="danger-soft"
              onPress={() => setStopping(true)}
            >
              {t("oversight.academySide.share.stop")}
            </Button>
          </div>
        ) : null}
      </Panel>
      <FiguresTable share={share} />
      <DocumentsTable share={share} />
      <RequestsList requests={share.requests} />
      <OpeningsTable share={share} />
      <OverlayConfirm
        body={t("oversight.academySide.share.stop.body", { name: text(link.name) })}
        confirmLabel={t("oversight.academySide.share.stop")}
        isOpen={stopping}
        isPending={stop.isPending}
        title={t("oversight.academySide.share.stop.title", { name: text(link.name) })}
        tone="danger"
        onCancel={() => setStopping(false)}
        onConfirm={() =>
          stop.mutate(
            { linkId: link.id },
            {
              intentKey: stopKey,
              onSuccess: () => {
                setStopping(false);
                notify.success(t("oversight.academySide.share.stop.done"));
              },
              onError: () => {
                setStopping(false);
                notify.error(t("oversight.state.error.title"));
              },
            },
          )
        }
      />
    </div>
  );
}

export function AcademySideShareScreen() {
  const { t, text } = useI18n();
  const side = useAcademySideContext();
  const links = useAuthorityLinks();
  const [params, setParams] = useSearchParams();
  const chosen = params.get("link") ?? undefined;
  const share = useWhatWeShare(chosen);
  return (
    <div className="space-y-5">
      <PageHeader
        description={t("oversight.academySide.share.description", {
          academy: text(side.academy.name),
        })}
        title={t("oversight.academySide.nav.share")}
      />
      {links.data && links.data.links.length > 1 ? (
        <Segment
          aria-label={t("oversight.academySide.share.tabs")}
          selectedKey={share.data?.link.id ?? chosen ?? links.data.links[0]!.id}
          size="sm"
          onSelectionChange={(key) =>
            setParams(
              (prev) => {
                const out = new URLSearchParams(prev);
                out.set("link", String(key));
                return out;
              },
              { replace: true },
            )
          }
        >
          {links.data.links.map((l) => (
            <Segment.Item key={l.id} id={l.id}>
              {l.kind === "authority" ? side.authority.shortName : text(l.name)}
            </Segment.Item>
          ))}
        </Segment>
      ) : null}
      <QueryState query={share} rows={10}>
        {(data) => <ShareBody share={data} />}
      </QueryState>
    </div>
  );
}

/* --------------------------------------------------------------------------------- the links */

function LinkCard({
  link,
  onAccept,
}: {
  link: AuthorityLink;
  onAccept: (link: AuthorityLink) => void;
}) {
  const { t, text, td } = useI18n();
  const { date, n } = useFmt();
  const side = useAcademySideContext();
  const decline = useDeclineAuthorityLink();
  // A refusal that named a wait is counted down and the action waits for it.
  const wait = useRetryAfter(decline.error);
  // One intent per decision: a retry after a lost answer replays the first attempt.
  const declineKey = useIntentKey();
  const name = text(link.name);
  return (
    <Panel
      aside={
        <SideState
          label={td(`oversight.academySide.links.state.${link.state}`, "")}
          tone={link.state === "linked" ? "done" : link.state === "waiting" ? "waiting" : "quiet"}
        />
      }
      title={name}
    >
      <div className="space-y-3">
        <p className="text-sm text-muted">
          {link.state === "linked"
            ? t("oversight.academySide.links.linkedSince", {
                date: link.since ? date(link.since) : "",
                name: link.acceptedBy ? text(link.acceptedBy.person.name) : "",
                basis: link.basis ? text(link.basis) : "",
              })
            : link.state === "waiting"
              ? t("oversight.academySide.links.asked", {
                  date: link.invitedOn ? date(link.invitedOn) : "",
                  who: link.askedBy
                    ? `${text(link.askedBy.name)}${link.askedBy.title ? `, ${text(link.askedBy.title)}` : ""}`
                    : text(link.name),
                })
              : td(`oversight.academySide.links.state.${link.state}`, "")}
        </p>
        {link.state === "waiting" ? (
          <>
            <h3 className="text-sm font-semibold">
              {t("oversight.academySide.links.asksToLink", { name })}
            </h3>
            <ul className="space-y-1 text-sm">
              {link.crosses.map((level) => (
                <li key={level} className="flex gap-2">
                  <span
                    aria-hidden
                    className="inline-grid size-5 shrink-0 place-items-center rounded-mark bg-surface-secondary text-xs font-semibold"
                  >
                    {level}
                  </span>
                  {td(`oversight.academySide.share.level.${level}`, "", { minCount: "" })}
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted">{t("oversight.academySide.share.never")}</p>
            <p className="text-sm">
              <span className="font-medium">{t("oversight.academySide.links.why")}</span>{" "}
              {link.basis ? text(link.basis) : t("oversight.academySide.links.whyChoice", { name })}
            </p>
            <p className="text-sm">
              <span className="font-medium">{t("oversight.academySide.share.how")}</span>{" "}
              {t("oversight.academySide.share.howValue")}
            </p>
            <p className="text-sm text-muted">
              {t("oversight.academySide.links.figures", { count: n(link.wouldShare.figures) })}
            </p>
            <RateLimitNotice error={decline.error} />
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-separator pt-3">
              <span className="me-auto text-xs text-muted">
                {t("oversight.academySide.links.confirm")}
              </span>
              {link.can.decline ? (
                <Button
                  isDisabled={wait.waiting}
                  isPending={decline.isPending}
                  size="sm"
                  variant="tertiary"
                  onPress={() =>
                    decline.mutate(
                      { linkId: link.id },
                      {
                        intentKey: declineKey,
                        onError: () => notify.error(t("oversight.state.error.title")),
                      },
                    )
                  }
                >
                  {t("oversight.academySide.links.decline")}
                </Button>
              ) : null}
              {link.can.accept ? (
                <Button size="sm" variant="primary" onPress={() => onAccept(link)}>
                  {t("oversight.academySide.links.accept")}
                </Button>
              ) : (
                <span className="flex items-center gap-1.5 text-xs text-muted">
                  <Lock aria-hidden className="size-3.5" />
                  {t("oversight.academySide.links.ownerOnly", {
                    role: side.viewer.role === "admin" ? side.viewer.role : "",
                  })}
                </span>
              )}
            </div>
          </>
        ) : link.state === "linked" ? (
          <ActionLink href={`/academy-side/share?link=${link.id}`}>
            {t("oversight.academySide.nav.share")}
          </ActionLink>
        ) : null}
      </div>
    </Panel>
  );
}

export function AcademySideLinksScreen() {
  const { t, text, td } = useI18n();
  const side = useAcademySideContext();
  const links = useAuthorityLinks();
  const accept = useAcceptAuthorityLink();
  // A refusal that named a wait is counted down and the action waits for it.
  const acceptWait = useRetryAfter(accept.error);
  // One intent per decision: a retry after a lost answer replays the first attempt.
  const acceptKey = useIntentKey();
  const [confirming, setConfirming] = useState<AuthorityLink | null>(null);
  return (
    <div className="space-y-5">
      <PageHeader
        description={t("oversight.academySide.links.description", {
          academy: text(side.academy.name),
        })}
        title={t("oversight.academySide.nav.links")}
      />
      <QueryState query={links} rows={8}>
        {(data) => (
          <>
            <div className="space-y-4">
              {data.links.map((l) => (
                <LinkCard key={l.id} link={l} onAccept={setConfirming} />
              ))}
            </div>
            {confirming ? (
              <OverlaySheet
                footer={
                  <>
                    <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
                    <Button
                      isDisabled={acceptWait.waiting}
                      isPending={accept.isPending}
                      size="sm"
                      variant="primary"
                      onPress={() =>
                        accept.mutate(
                          { linkId: confirming.id },
                          {
                            intentKey: acceptKey,
                            onSuccess: () => {
                              notify.success(
                                t("oversight.academySide.links.accepted", {
                                  name: text(confirming.name),
                                }),
                              );
                              setConfirming(null);
                            },
                            onError: () => notify.error(t("oversight.state.error.title")),
                          },
                        )
                      }
                    >
                      <Key aria-hidden className="size-4" />
                      {t("oversight.academySide.links.acceptPasskey")}
                    </Button>
                  </>
                }
                kicker={t("oversight.academySide.nav.links")}
                title={t("oversight.academySide.links.confirmTitle")}
                onClose={() => setConfirming(null)}
              >
                <div className="space-y-4">
                  <RateLimitNotice error={accept.error} />
                  <SidePerson
                    detail={td(`oversight.academySide.role.${data.confirm.role}`, "")}
                    person={data.confirm.person}
                  />
                  <p className="text-sm">
                    {t("oversight.academySide.links.confirmBody", {
                      name: text(confirming.name),
                    })}
                  </p>
                  <p className="text-sm text-muted">{t("oversight.academySide.links.passkey")}</p>
                </div>
              </OverlaySheet>
            ) : null}
            <section aria-labelledby="links-other" className="space-y-1 text-sm">
              <h2 className="font-semibold" id="links-other">
                {t("oversight.academySide.links.other")}
              </h2>
              <p className="max-w-prose text-muted">
                {t("oversight.academySide.links.otherBody", { academy: text(side.academy.name) })}
              </p>
            </section>
          </>
        )}
      </QueryState>
    </div>
  );
}

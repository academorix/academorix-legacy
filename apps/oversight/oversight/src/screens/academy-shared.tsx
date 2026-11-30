import type {
  AcademyPage,
  AcademyShared,
  RequestRow,
  SharedFigure,
  SharedOpening,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import {
  useAcademyShared,
  useCloseRequest,
  useRemindAcademyLink,
  useSession,
} from "@academorix/oversight-api/react";
import { CircleCheck, Clock } from "@gravity-ui/icons";
import { Button, Input, Label, TextField } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { DocStatusChip } from "@/screens/academy-licence";
import { Ltr } from "@/components/case-kit/case-kit";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { ChoiceCards, CountedText } from "@/components/fields/fields";
import { EntityLink } from "@/components/entity-link/entity-link";
import { EmptyState } from "@/components/kit-console/empty-state";
import {
  AsOfLine,
  Fact,
  Facts,
  Panel,
  PersonLine,
  QueryState,
  usePrivacyText,
  useSafetyText,
} from "@/components/kit/kit";
import { ActionLink } from "@/components/pressable/pressable";
import { RequestStatusChip, useRequestWords } from "@/components/request-kit/request-kit";
import { useFmt } from "@/functions/format.function";
import { useI18n, type OversightI18nValue } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { isPersonRefusal } from "@/functions/person.function";
import { useTextRef } from "@/functions/text-ref.function";
import { TextBlock } from "@/components/text-block/text-block";
import { StatusChip } from "@/components/kit-console/status-chip";

/*
 * The academy page's Shared tab (design canvas, board CcAcademyShared, "what it shares with the
 * authority"): the link and its legal basis, the requests, what is sent automatically, who has
 * opened what, and the documents sent. Every figure is printed as the server sent it: a count of
 * adults or sessions, or a count, rate or band that is already suppressed. Nothing here names a
 * child: a record under a request is read in its own view, never in this tab.
 */

type Translate = OversightI18nValue["t"];
type Fmt = ReturnType<typeof useFmt>;
type Sentence = ReturnType<typeof useTextRef>;

const LEVELS = ["a", "b", "c", "d"] as const;
type Level = (typeof LEVELS)[number];

function useFigureText() {
  const { t } = useI18n();
  const { n } = useFmt();
  const privacy = usePrivacyText();
  const safety = useSafetyText();
  return (f: SharedFigure) => {
    const v = f.value;
    switch (v.kind) {
      case "of":
        return t(
          v.unit === "staff" && f.key === "training_coverage"
            ? "oversight.record.shared.ofStaff"
            : "oversight.record.shared.of",
          {
            n: n(v.n),
            of: n(v.of),
          },
        );
      case "number":
        return n(v.n);
      case "rate":
        return t("oversight.record.shared.ratioValue", {
          rate: privacy.rate(v.rate),
          sessions: v.sessions,
        });
      case "athletes":
        return t("oversight.record.shared.athletesValue", {
          total: privacy.count(v.total),
          cells: n(v.cells),
          hidden: n(v.hidden),
          hiddenWord: t("oversight.privacy.fewerThan"),
        });
      case "incidents":
        return t("oversight.record.shared.incidentsValue", {
          injury: safety(v.injury),
          illness: safety(v.illness),
          other: safety(v.other),
        });
      case "safety":
        return safety(v.value);
      case "live":
        return t("oversight.record.shared.liveValue", {
          sessions: v.sessions,
          athletes: privacy.count(v.athletes),
        });
    }
  };
}

function LinkPanel({ page, data }: { page: AcademyPage; data: AcademyShared }) {
  const { t, text } = useI18n();
  const { date, n } = useFmt();
  const remind = useRemindAcademyLink();
  const link = data.link;
  if (link.state === "waiting")
    return (
      <Panel title={t("oversight.record.shared.waitingTitle")}>
        <div className="space-y-3 text-sm">
          <p className="font-medium">
            {t("oversight.record.shared.waiting", { academy: text(page.academy.name) })}
          </p>
          <p className="text-muted">
            {t("oversight.record.shared.waitingBody", { date: date(link.invitedOn) })}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {data.can.remind ? (
              <Button
                isPending={remind.isPending}
                size="sm"
                variant="secondary"
                onPress={() =>
                  remind.mutate(
                    { academyId: page.academy.id },
                    {
                      onSuccess: () => notify.success(t("oversight.record.shared.reminded.done")),
                      onError: () => notify.error(t("oversight.record.shared.remindError")),
                    },
                  )
                }
              >
                {t("oversight.record.shared.remind")}
              </Button>
            ) : null}
            {link.remindedOn ? (
              <span className="text-xs text-muted">
                {t("oversight.record.shared.reminded", { date: date(link.remindedOn) })}
              </span>
            ) : null}
          </div>
        </div>
      </Panel>
    );
  return (
    <Panel
      aside={
        <StatusChip icon={CircleCheck} label={t("oversight.record.shared.linked")} tone="success" />
      }
      title={t("oversight.record.shared.linkTitle")}
    >
      <Facts>
        <Fact label={t("oversight.record.shared.linked")}>
          <PersonLine
            detail={t("oversight.record.shared.accepted", { date: date(link.acceptedOn) })}
            person={link.acceptedBy}
          />
        </Fact>
        <Fact label={t("oversight.record.shared.basis")}>{text(link.legalBasis)}</Fact>
        <Fact label={t("oversight.record.shared.since")}>
          {t("oversight.record.shared.sinceLine", {
            date: date(link.since),
            time: link.figuresAt,
            minutes: n(link.liveEveryMinutes),
          })}
        </Fact>
      </Facts>
      <div className="mt-4 space-y-1.5">
        <h3 className="text-xs font-medium text-muted">{t("oversight.record.shared.levels")}</h3>
        <ul className="space-y-1 text-sm">
          {LEVELS.map((l: Level) => (
            <li key={l} className="flex items-baseline gap-2">
              <span
                aria-hidden
                className="inline-flex size-5 shrink-0 items-center justify-center rounded-mark bg-surface-secondary text-xs font-semibold"
              >
                {l.toUpperCase()}
              </span>
              <span>{t(`oversight.record.shared.level.${l}`)}</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-4 text-xs text-muted">
        {t("oversight.record.shared.sameAs", { academy: text(page.academy.name) })}
      </p>
    </Panel>
  );
}

/** What happens after a refusal: close it, or record an order served outside Oversight. */
function RefusedNext({ request, academy }: { request: RequestRow; academy: string }) {
  const { t } = useI18n();
  const session = useSession();
  const close = useCloseRequest();
  const [how, setHow] = useState<"close" | "legal_channel" | null>(null);
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [person, setPerson] = useState(false);
  const authority = session.data?.authority.shortName ?? "";
  const submit = () => {
    setError(null);
    setPerson(false);
    if (how === null) return;
    close.mutate(
      {
        requestId: request.id,
        how,
        ...(how === "legal_channel" ? { reference } : {}),
        ...(note.trim() ? { note } : {}),
      },
      {
        onSuccess: () => notify.success(t("oversight.record.shared.closedDone")),
        onError: (e) => {
          if (isPersonRefusal(e)) setPerson(true);
          else if (isApiError(e, "invalid_argument"))
            setError(t("oversight.record.shared.referenceError"));
          else notify.error(t("oversight.record.shared.closeError"));
        },
      },
    );
  };
  return (
    <form
      noValidate
      className="mt-3 space-y-3 border-t border-separator pt-3"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <p className="text-sm">
        {t("oversight.record.shared.nothingShared", { academy, authority })}
      </p>
      <ChoiceCards
        label={t("oversight.record.shared.next")}
        options={[
          {
            id: "close" as const,
            label: t("oversight.record.shared.nextClose"),
            description: t("oversight.record.shared.nextCloseBody"),
          },
          {
            id: "legal_channel" as const,
            label: t("oversight.record.shared.nextLegal"),
            description: t("oversight.record.shared.nextLegalBody"),
          },
        ]}
        value={how}
        onChange={setHow}
      />
      {how === "legal_channel" ? (
        <TextField
          fullWidth
          isInvalid={error !== null}
          isRequired
          value={reference}
          onChange={setReference}
        >
          <Label>{t("oversight.record.shared.reference")}</Label>
          <Input dir="ltr" />
          {error ? <p className="text-sm text-danger">{error}</p> : null}
        </TextField>
      ) : null}
      {how !== null ? (
        <CountedText
          counter=""
          description={t("oversight.record.shared.noteHint", { authority })}
          errorMessage={person ? t("oversight.person.refused") : undefined}
          isRequired={false}
          label={t("oversight.record.shared.note")}
          max={500}
          rows={3}
          value={note}
          onChange={(v) => {
            setNote(v);
            setPerson(false);
          }}
        />
      ) : null}
      <div className="flex justify-end">
        <Button
          isDisabled={how === null}
          isPending={close.isPending}
          size="sm"
          type="submit"
          variant="primary"
        >
          {how === "legal_channel"
            ? t("oversight.record.shared.legalAction")
            : t("oversight.record.shared.closeAction")}
        </Button>
      </div>
    </form>
  );
}

function Requests({ page, data }: { page: AcademyPage; data: AcademyShared }) {
  const { t, text } = useI18n();
  const { n, date } = useFmt();
  const words = useRequestWords();
  const sentence = useTextRef();
  const [open, setOpen] = useState<string | null>(null);
  if (!data.requests) return null;
  const { items, total } = data.requests;
  return (
    <Panel
      aside={<span className="text-xl leading-none type-figure">{n(total)}</span>}
      title={t("oversight.record.shared.requests")}
    >
      {items.length ? (
        <ul className="divide-y divide-separator">
          {items.map((r) => (
            <li key={r.id} className="space-y-1.5 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <EntityLink className="font-semibold" entity={{ kind: "request", id: r.id }}>
                  <Ltr>{r.id}</Ltr>
                </EntityLink>
                <RequestStatusChip status={r.status} />
              </div>
              <p className="text-sm">
                {words.kind(r.recordKind)} · {words.scope(r)}
              </p>
              <p className="text-xs text-muted">
                {t("oversight.record.shared.askedBy", { name: text(r.askedBy.name) })}
                {r.approvedAt
                  ? ` · ${t("oversight.record.shared.approvedBy", { name: text(r.approver.name) })}`
                  : ""}
              </p>
              {r.status === "shared" && !r.includeIdentity ? (
                <p className="text-xs text-muted">{t("oversight.record.shared.identity")}</p>
              ) : null}
              {r.refusal ? (
                <div className="space-y-1 text-sm">
                  <p className="text-xs text-muted">
                    {t("oversight.record.shared.refusedOn", {
                      date: date(r.refusal.at),
                      days: Math.max(
                        0,
                        Math.round((Date.parse(r.refusal.at) - Date.parse(r.askedAt)) / 86_400_000),
                      ),
                    })}
                  </p>
                  <p>
                    <PersonLine
                      detail={t("oversight.record.shared.refusedBy", {
                        when: words.when(r.refusal.at),
                      })}
                      person={r.refusal.by}
                    />
                  </p>
                  <TextBlock>{sentence("oversight.requestRefusal.", r.refusal.reason)}</TextBlock>
                  {r.can.close ? (
                    open === r.id ? (
                      <RefusedNext academy={text(page.academy.name)} request={r} />
                    ) : (
                      <Button size="sm" variant="secondary" onPress={() => setOpen(r.id)}>
                        {t("oversight.record.shared.next")}
                      </Button>
                    )
                  ) : null}
                </div>
              ) : null}
              {r.closed ? (
                <p className="text-xs text-muted">
                  {t("oversight.record.shared.closedLine", {
                    date: date(r.closed.at),
                    how: t(`oversight.record.shared.how.${r.closed.how}`, {
                      reference: r.closed.reference ?? "",
                    }),
                  })}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">{t("oversight.record.shared.requestsEmpty")}</p>
      )}
    </Panel>
  );
}

/** The automatic-figures table's columns. Module-level: its cells are not components defined during render. */
function automaticColumns(
  t: Translate,
  td: OversightI18nValue["td"],
  time: Fmt["time"],
  figure: (f: SharedFigure) => ReactNode,
): SummaryColumn<SharedFigure>[] {
  return [
    {
      id: "figure",
      header: t("oversight.record.shared.col.figure"),
      cell: (f) => td(`oversight.record.shared.figure.${f.key}`, f.key),
    },
    {
      id: "last",
      header: t("oversight.record.shared.col.last"),
      cell: (f) => <span className="text-sm">{figure(f)}</span>,
    },
    {
      id: "sent",
      header: t("oversight.record.shared.col.sent"),
      cell: (f) => (
        <span className="whitespace-nowrap text-sm">
          {t("oversight.record.shared.today", { time: time(f.sentAt) })}
        </span>
      ),
    },
    {
      id: "often",
      header: t("oversight.record.shared.col.often"),
      cell: (f) => <span className="text-sm">{t(`oversight.record.shared.every.${f.every}`)}</span>,
    },
  ];
}

function Automatic({ data }: { data: AcademyShared }) {
  const { t, td } = useI18n();
  const { n, time } = useFmt();
  const figure = useFigureText();
  const columns = automaticColumns(t, td, time, figure);
  return (
    <Panel
      aside={
        <span className="flex items-center gap-3">
          <AsOfLine at={data.automatic.workedOutAt} />
          <span className="text-xl leading-none type-figure">{n(data.automatic.total)}</span>
        </span>
      }
      className="xl:col-span-2"
      title={t("oversight.record.shared.automatic")}
    >
      {data.automatic.rows.length ? (
        <>
          <SummaryTable
            caption={t("oversight.record.shared.automatic")}
            columns={columns}
            getRowId={(f) => f.key}
            minWidth={680}
            rows={data.automatic.rows}
          />
          <p className="mt-3 text-xs text-muted">
            {t("oversight.record.shared.figuresNote", {
              shown: n(data.automatic.rows.length),
              total: n(data.automatic.total),
            })}
          </p>
        </>
      ) : (
        <EmptyState
          title={t("oversight.record.shared.waitingTitle")}
          icon={<Clock aria-hidden className="size-5" />}
        />
      )}
    </Panel>
  );
}

/** The openings table's columns. Module-level: its cells are not components defined during render. */
function openingColumns(
  t: Translate,
  td: OversightI18nValue["td"],
  text: OversightI18nValue["text"],
  date: Fmt["date"],
  time: Fmt["time"],
  sentence: Sentence,
): SummaryColumn<SharedOpening>[] {
  return [
    {
      id: "official",
      header: t("oversight.record.shared.col.official"),
      cell: (o) => (
        <span className="block space-y-0.5">
          <PersonLine person={o.by} />
          <span className="block text-xs font-normal text-muted">
            {td(`oversight.role.${o.role}`, o.role)}
          </span>
        </span>
      ),
    },
    {
      id: "when",
      header: t("oversight.record.shared.col.when"),
      cell: (o) => (
        <span className="whitespace-nowrap text-sm">
          {date(o.at)} <span dir="ltr">{time(o.at)}</span>
        </span>
      ),
    },
    {
      id: "what",
      header: t("oversight.record.shared.col.what"),
      cell: (o) => (
        <span className="block space-y-0.5 text-sm">
          <span className="block">
            {sentence("oversight.openingWhat.", o.what)}
            {o.branch ? ` · ${text(o.branch)}` : ""}
          </span>
          {o.requestId ? (
            <EntityLink entity={{ kind: "request", id: o.requestId }}>
              <Ltr>{o.requestId}</Ltr>
            </EntityLink>
          ) : null}
        </span>
      ),
    },
    {
      id: "reason",
      header: t("oversight.record.shared.col.reason"),
      cell: (o) => (
        <span className="text-sm">{sentence("oversight.openingReason.", o.reason)}</span>
      ),
    },
  ];
}

function Openings({ data }: { data: AcademyShared }) {
  const { t, td, text } = useI18n();
  const { n, date, time } = useFmt();
  const sentence = useTextRef();
  const authority = useSession().data?.authority.shortName ?? "";
  const columns = openingColumns(t, td, text, date, time, sentence);
  return (
    <Panel
      aside={<span className="text-xl leading-none type-figure">{n(data.openings.total)}</span>}
      title={t("oversight.record.shared.openings", { authority })}
    >
      <p className="mb-3 text-xs text-muted">{t("oversight.record.shared.openingsNote")}</p>
      {data.openings.latest.length ? (
        <>
          <SummaryTable
            caption={t("oversight.record.shared.openings", { authority })}
            columns={columns}
            getRowId={(o) => o.id}
            minWidth={620}
            rows={data.openings.latest}
          />
          <p className="mt-3 text-xs text-muted">
            {t("oversight.record.shared.openingsFoot", {
              shown: n(data.openings.latest.length),
              total: n(data.openings.total),
              since: date(data.openings.since),
            })}
          </p>
        </>
      ) : (
        <p className="text-sm text-muted">{t("oversight.record.shared.requestsEmpty")}</p>
      )}
    </Panel>
  );
}

function Documents({ page, data }: { page: AcademyPage; data: AcademyShared }) {
  const { t, td, text } = useI18n();
  const { n, date } = useFmt();
  return (
    <Panel
      aside={<span className="text-xl leading-none type-figure">{n(data.documents.total)}</span>}
      title={t("oversight.record.shared.documentsSent")}
    >
      <ul className="divide-y divide-separator">
        {data.documents.latest.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <span className="min-w-0 text-sm">
              <span className="block font-medium">
                {td(`oversight.docKind.${d.kind}`, d.kind, { version: d.version ?? 0 })}
              </span>
              <span className="block text-xs text-muted">
                {[d.sentOn ? date(d.sentOn) : "", d.sentBy ? text(d.sentBy.name) : ""]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            <DocStatusChip status={d.status} />
          </li>
        ))}
      </ul>
      <div className="mt-3">
        <ActionLink href={`/academies/${page.academy.id}/licence`}>
          {t("oversight.record.shared.allDocuments", { count: n(data.documents.total) })}
        </ActionLink>
      </div>
    </Panel>
  );
}

export function SharedTab({ page }: { page: AcademyPage }) {
  const query = useAcademyShared(page.academy.id);
  return (
    <QueryState query={query} rows={6}>
      {(data) => (
        <div className="grid gap-4 xl:grid-cols-2">
          <LinkPanel data={data} page={page} />
          <Requests data={data} page={page} />
          <Automatic data={data} />
          {data.link.state === "linked" ? <Openings data={data} /> : null}
          {data.link.state === "linked" ? <Documents data={data} page={page} /> : null}
        </div>
      )}
    </QueryState>
  );
}

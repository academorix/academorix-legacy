import {
  isApiError,
  type CorrectiveActionDetail,
  type CorrectiveActionRow,
  type CorrectiveEntry,
  type CorrectiveStatus,
  type FindingSeverity,
  type OversightSession,
} from "@academorix/oversight-api";
import {
  useAddCorrectiveActionToCase,
  useCorrectiveAction,
  useDecideCorrectiveAction,
  useIntentKey,
} from "@academorix/oversight-api/react";
import {
  Check,
  Clock,
  Envelope,
  EyeSlash,
  FileText,
  Lock,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";

import { EntityLink } from "@/components/entity-link/entity-link";
import { ExportMenu } from "@/components/export-menu/export-menu";
import { CountedText } from "@/components/fields/fields";
import { PhotoList, SeverityChip, useFieldWords } from "@/components/field-kit/field-kit";
import { InspectionsTabs } from "@/components/inspections-tabs/inspections-tabs";
import { Fact, Facts, PersonLine, QueryState } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { ALL, type ResourceFilter } from "@/components/kit-console/filters";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import {
  ResourceTable,
  type ResourceColumn,
  type RowAction,
} from "@/components/kit-console/resource-table";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import { KpiTile, KpiTiles } from "@/components/kpi/kpi";
import { useOffices } from "@/components/map-filters/map-filters";
import { Notice } from "@/components/notice/notice";
import { OverlayConfirm, OverlaySheet } from "@/components/overlay/overlay";
import { Pressable } from "@/components/pressable/pressable";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { notify } from "@/components/notify/notify";
import { isPersonRefusal } from "@/functions/person.function";

/*
 * Corrective actions (design canvas, board CcCorrective): what academies must fix after a
 * finding, their replies, and what the inspector decides. One action opens in a drawer named in
 * the address (`/corrective/:actionId`). An action never names a child: a reply is a count or a
 * document, and an attachment that names children is blocked by the server before anyone here
 * could open it. Who may decide is the row's `canDecide`.
 */

const SEVERITIES: readonly FindingSeverity[] = ["critical", "major", "minor"];
const STATUSES: readonly CorrectiveStatus[] = ["overdue", "replied", "waiting", "accepted"];
const TABLE = "corrective-actions";
const MESSAGE_MAX = 500;
const rowId = (row: CorrectiveActionRow) => row.id;

function CorrectiveStatusChip({
  row,
}: {
  row: Pick<CorrectiveActionRow, "status" | "overdueDays">;
}) {
  const { t } = useI18n();
  if (row.status === "overdue")
    return (
      <StatusChip
        icon={TriangleExclamation}
        label={
          row.overdueDays !== undefined
            ? t("oversight.corrective.status.overdue", { days: row.overdueDays })
            : t("oversight.corrective.status.overduePlain")
        }
        tone="danger"
      />
    );
  if (row.status === "replied")
    return (
      <StatusChip icon={Envelope} label={t("oversight.corrective.status.replied")} tone="accent" />
    );
  if (row.status === "accepted")
    return (
      <StatusChip icon={Check} label={t("oversight.corrective.status.accepted")} tone="success" />
    );
  return (
    <StatusChip icon={Clock} label={t("oversight.corrective.status.waiting")} tone="default" />
  );
}

function useColumns(search: string): ResourceColumn<CorrectiveActionRow>[] {
  const { t, text } = useI18n();
  const { day } = useFmt();
  const names = useNames();
  const words = useFieldWords();
  return [
    {
      id: "finding",
      header: t("oversight.corrective.col.finding"),
      isPrimary: true,
      minWidth: 280,
      cell: (row) => (
        <span className="block space-y-0.5">
          <Pressable
            className="font-semibold"
            href={`/corrective/${encodeURIComponent(row.id)}${search}`}
            look="text"
          >
            {words.title(row.title)}
          </Pressable>
          <span className="block text-xs font-normal text-muted">
            {[text(row.academy.name), names.office(row.officeId)].filter(Boolean).join(" · ")}
          </span>
        </span>
      ),
    },
    {
      id: "severity",
      header: t("oversight.corrective.col.severity"),
      cell: (row) => <SeverityChip severity={row.severity} />,
    },
    {
      id: "raised",
      header: t("oversight.corrective.col.raised"),
      cell: (row) => <span className="whitespace-nowrap">{day(row.raisedOn)}</span>,
    },
    {
      id: "replyBy",
      header: t("oversight.corrective.col.replyBy"),
      cell: (row) => <span className="whitespace-nowrap">{day(row.replyBy)}</span>,
    },
    {
      id: "status",
      header: t("oversight.corrective.col.status"),
      card: "status",
      cell: (row) => <CorrectiveStatusChip row={row} />,
    },
    {
      id: "inspector",
      header: t("oversight.drawer.inspection.inspector"),
      cell: (row) => <PersonLine person={row.inspector} />,
    },
  ];
}

/** One entry of an action's story. */
function Entry({ entry }: { entry: CorrectiveEntry }) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  const words = useFieldWords();
  const name = entry.by ? text(entry.by.name) : "";
  const title =
    entry.kind === "raised"
      ? name
        ? t("oversight.corrective.entry.raisedBy", { name })
        : t("oversight.corrective.entry.raised")
      : entry.kind === "accepted"
        ? name
          ? t("oversight.corrective.entry.accepted", { name })
          : t("oversight.corrective.entry.acceptedPlain")
        : entry.kind === "asked_again"
          ? t("oversight.corrective.entry.asked_again", { name })
          : entry.kind === "reopened"
            ? t("oversight.corrective.entry.reopened", { name })
            : entry.kind === "added_to_case"
              ? t("oversight.corrective.entry.added_to_case", { number: entry.caseId ?? "" })
              : t(`oversight.corrective.entry.${entry.kind}`);
  return (
    <li className="space-y-1.5 py-3 text-sm first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="font-semibold">{title}</p>
        <p className="text-xs whitespace-nowrap text-muted">
          {date(entry.on)}
          {entry.time ? (
            <>
              {" · "}
              <span dir="ltr">{entry.time}</span>
            </>
          ) : null}
        </p>
      </div>
      {entry.text ? <p>{words.story(entry.text)}</p> : null}
      {entry.message ? <p>{entry.message}</p> : null}
      {entry.attachments?.map((a) => (
        <div key={a.name.key} className="space-y-1">
          <p className="flex flex-wrap items-center gap-2">
            <FileText aria-hidden className="size-4 shrink-0 text-muted" />
            <span>{words.story(a.name)}</span>
            {a.state === "blocked" ? (
              <StatusChip
                icon={Lock}
                label={t("oversight.corrective.attachment.blocked")}
                tone="danger"
              />
            ) : (
              <StatusChip
                icon={Check}
                label={t("oversight.corrective.attachment.kept")}
                tone="default"
              />
            )}
          </p>
          {a.state === "blocked" ? (
            <p className="text-xs text-muted">{t("oversight.corrective.attachment.blockedWhy")}</p>
          ) : null}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        {entry.inspectionId ? (
          <EntityLink entity={{ kind: "inspection", id: entry.inspectionId }}>
            {t("oversight.corrective.openVisit")}
          </EntityLink>
        ) : null}
        {entry.hiddenFromAcademy ? (
          <span className="inline-flex items-center gap-1 text-muted">
            <EyeSlash aria-hidden className="size-3.5" />
            {t("oversight.corrective.entry.hidden")}
          </span>
        ) : null}
      </div>
    </li>
  );
}

function ActionBody({
  action,
  asking,
  message,
  missing,
  person,
  onMessage,
  refusal,
}: {
  action: CorrectiveActionDetail;
  asking: boolean;
  message: string;
  missing: boolean;
  /** The server refused the message: it holds a person. */
  person: boolean;
  onMessage: (value: string) => void;
  refusal: string | null;
}) {
  const { t, td, text } = useI18n();
  const { date, n } = useFmt();
  const names = useNames();
  const words = useFieldWords();
  const pillar = action.standardKey.split(".")[0] ?? "";
  return (
    <>
      {refusal ? <Notice kind="danger" role="alert" title={refusal} /> : null}
      {action.headline ? <p className="text-sm">{words.story(action.headline)}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <SeverityChip severity={action.severity} />
        <CorrectiveStatusChip row={action} />
        <PersonLine person={action.inspector} />
        {action.addedToCase ? (
          <EntityLink entity={{ kind: "case", id: action.addedToCase.id }}>
            {t("oversight.corrective.addedToCase", { number: action.addedToCase.number })}
          </EntityLink>
        ) : null}
      </div>

      <Facts>
        <Fact label={t("oversight.corrective.detail.academy")}>
          <EntityLink entity={{ kind: "academy", id: action.academy.id }}>
            {text(action.academy.name)}
          </EntityLink>
          <span className="text-muted">
            {[names.area(action.areaId), names.office(action.officeId)]
              .filter(Boolean)
              .map((part) => ` · ${part}`)
              .join("")}
          </span>
        </Fact>
        <Fact label={t("oversight.corrective.detail.from")}>
          {action.from.caseId ? (
            <EntityLink entity={{ kind: "case", id: action.from.caseId }}>
              {action.from.by
                ? t("oversight.corrective.detail.from.caseBy", {
                    number: action.from.caseNumber ?? action.from.caseId,
                    date: date(action.from.on),
                    name: text(action.from.by.name),
                  })
                : t("oversight.corrective.detail.from.case", {
                    number: action.from.caseNumber ?? action.from.caseId,
                    date: date(action.from.on),
                  })}
            </EntityLink>
          ) : action.from.inspectionId ? (
            <EntityLink entity={{ kind: "inspection", id: action.from.inspectionId }}>
              {t("oversight.corrective.detail.from.visit", { date: date(action.from.on) })}
            </EntityLink>
          ) : (
            t("oversight.corrective.detail.from.visit", { date: date(action.from.on) })
          )}
        </Fact>
        <Fact label={t("oversight.corrective.detail.standard")}>
          {t("oversight.corrective.detail.standardLine", {
            standard: td(`oversight.standard.${action.standardKey}`, action.standardKey),
            pillar: td(`oversight.pillar.${pillar}`, pillar),
            version: action.packVersion,
          })}
        </Fact>
        <Fact label={t("oversight.corrective.detail.replyBy")}>{date(action.replyBy)}</Fact>
      </Facts>

      {action.what ? (
        <section className="space-y-1.5">
          <h3 className="font-semibold">{t("oversight.corrective.detail.what")}</h3>
          <p className="text-sm">{action.what}</p>
          <PhotoList label={t("oversight.corrective.detail.photos")} photos={action.photos} />
        </section>
      ) : null}

      {action.figures ? (
        <section className="space-y-1.5 rounded-surface bg-surface-secondary p-3">
          <h3 className="font-semibold">{t("oversight.corrective.detail.figures")}</h3>
          <p className="text-sm">{words.story(action.figures.text)}</p>
          <p className="text-xs text-muted">{words.story(action.figures.source)}</p>
        </section>
      ) : null}

      <section className="space-y-2">
        <h3 className="font-semibold">{t("oversight.corrective.detail.history")}</h3>
        <ol className="divide-y divide-separator">
          {action.history.map((entry) => (
            <Entry key={entry.id} entry={entry} />
          ))}
        </ol>
      </section>

      {asking ? (
        <CountedText
          counter={t("oversight.corrective.message.counter", {
            count: n(message.length),
            max: n(MESSAGE_MAX),
          })}
          description={t("oversight.corrective.message.hint")}
          errorMessage={
            person
              ? t("oversight.person.refused")
              : missing
                ? t("oversight.corrective.message.required")
                : undefined
          }
          label={t("oversight.corrective.message.label")}
          max={MESSAGE_MAX}
          rows={3}
          value={message}
          onChange={onMessage}
        />
      ) : null}
    </>
  );
}

/** One action, in the drawer the address names. */
function ActionDrawer({ actionId, onClose }: { actionId: string; onClose: () => void }) {
  const { t } = useI18n();
  const words = useFieldWords();
  const action = useCorrectiveAction(actionId);
  const decide = useDecideCorrectiveAction();
  const addToCase = useAddCorrectiveActionToCase();
  // A refusal that named a wait is counted down and its action waits for it.
  const decideWait = useRetryAfter(decide.error);
  const addWait = useRetryAfter(addToCase.error);
  // One intent per open drawer for each kind of write (a success renews it): a retry after a lost
  // answer replays the first attempt, so a reply is decided once and an action added to a case once.
  const decideKey = useIntentKey();
  const addKey = useIntentKey();
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState("");
  const [missing, setMissing] = useState(false);
  const [person, setPerson] = useState(false);
  const [confirm, setConfirm] = useState<"accept" | "reopen" | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const data = action.data;

  const failed = (error: unknown) => {
    if (isPersonRefusal(error)) setPerson(true);
    else if (isApiError(error, "failed_precondition") && error.reason === "wrong_status")
      setRefusal(t("oversight.corrective.error.wrong_status"));
    else if (isApiError(error, "failed_precondition") && error.reason === "no_case")
      setRefusal(t("oversight.corrective.error.no_case"));
    else if (isApiError(error, "permission_denied"))
      setRefusal(t("oversight.corrective.error.permission_denied"));
    else notify.error(t("oversight.corrective.failed"));
  };

  const run = (decision: "accept" | "ask_again" | "reopen") => {
    setPerson(false);
    decide.mutate(
      { actionId, decision, message: decision === "ask_again" ? message.trim() : undefined },
      {
        intentKey: decideKey,
        onSuccess: () => {
          notify.success(t(`oversight.corrective.done.${decision}`));
          setRefusal(null);
          setConfirm(null);
          setAsking(false);
          setMessage("");
        },
        onError: (error) => {
          setConfirm(null);
          failed(error);
        },
      },
    );
  };

  const footer =
    data && (data.canDecide || data.canAddToCase) ? (
      asking ? (
        <>
          <Button
            isDisabled={decide.isPending}
            size="sm"
            variant="secondary"
            onPress={() => {
              setAsking(false);
              setMessage("");
              setMissing(false);
            }}
          >
            {t("oversight.overlay.cancel")}
          </Button>
          <Button
            isDisabled={decideWait.waiting}
            isPending={decide.isPending}
            size="sm"
            variant="primary"
            onPress={() => {
              if (!message.trim()) return setMissing(true);
              run("ask_again");
            }}
          >
            {t("oversight.corrective.askAgain.send")}
          </Button>
        </>
      ) : (
        <>
          {data.canAddToCase && data.caseToAdd ? (
            <Button
              isDisabled={addWait.waiting}
              isPending={addToCase.isPending}
              size="sm"
              variant="secondary"
              onPress={() =>
                addToCase.mutate(
                  { actionId },
                  {
                    intentKey: addKey,
                    onSuccess: () => {
                      notify.success(t("oversight.corrective.done.added"));
                      setRefusal(null);
                    },
                    onError: failed,
                  },
                )
              }
            >
              {t("oversight.corrective.addToCase", { number: data.caseToAdd.number })}
            </Button>
          ) : null}
          {data.canDecide && data.status === "accepted" ? (
            <Button
              isDisabled={decideWait.waiting}
              size="sm"
              variant="secondary"
              onPress={() => setConfirm("reopen")}
            >
              {t("oversight.corrective.reopen")}
            </Button>
          ) : null}
          {data.canDecide && data.status !== "accepted" ? (
            <>
              <Button size="sm" variant="secondary" onPress={() => setAsking(true)}>
                {t("oversight.corrective.askAgain")}
              </Button>
              <Button
                isDisabled={decideWait.waiting}
                size="sm"
                variant="primary"
                onPress={() => setConfirm("accept")}
              >
                {t("oversight.corrective.accept")}
              </Button>
            </>
          ) : null}
        </>
      )
    ) : undefined;

  return (
    <>
      <OverlaySheet
        dirty={asking && message.trim().length > 0}
        footer={footer}
        heading={data ? words.title(data.title) : undefined}
        kicker={data ? t("oversight.corrective.detail.title", { number: data.number }) : undefined}
        title={
          data
            ? t("oversight.corrective.detail.title", { number: data.number })
            : t("oversight.corrective.title")
        }
        width="standard"
        onClose={onClose}
      >
        <RateLimitNotice error={decide.error} />
        <RateLimitNotice error={addToCase.error} />
        <QueryState query={action} rows={6}>
          {(detail) => (
            <ActionBody
              action={detail}
              asking={asking}
              message={message}
              missing={missing}
              person={person}
              refusal={refusal}
              onMessage={(value) => {
                setMessage(value);
                setMissing(false);
                setPerson(false);
              }}
            />
          )}
        </QueryState>
      </OverlaySheet>
      <OverlayConfirm
        body={
          confirm === "reopen"
            ? t("oversight.corrective.confirm.reopen.body")
            : t("oversight.corrective.confirm.accept.body")
        }
        confirmLabel={
          confirm === "reopen" ? t("oversight.corrective.reopen") : t("oversight.corrective.accept")
        }
        isOpen={confirm !== null}
        isPending={decide.isPending}
        title={
          confirm === "reopen"
            ? t("oversight.corrective.confirm.reopen.title")
            : t("oversight.corrective.confirm.accept.title")
        }
        onCancel={() => setConfirm(null)}
        onConfirm={() => confirm && run(confirm)}
      />
    </>
  );
}

export function CorrectiveScreen({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const { n, day } = useFmt();
  const fieldWords = useFieldWords();
  const names = useNames();
  const navigate = useNavigate();
  const { actionId } = useParams();
  const [params, setParams] = useSearchParams();
  const scope = params.get("scope") ?? undefined;
  const severity = SEVERITIES.find((s) => s === params.get("severity"));
  const status = STATUSES.find((s) => s === params.get("status"));
  const inspectorId = params.get("inspector") ?? undefined;
  const search = params.toString() ? `?${params.toString()}` : "";
  const columns = useColumns(search);
  const offices = useOffices(session);

  // A changed filter or word is another query: the list starts over at its first page.
  const set = (changes: Record<string, string | null>) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  };

  // Typing searches after a short pause. What is typed stays in this component: never in the
  // address bar or the history (the other filters are in the address, a typed word is not).
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const searched = typed.trim();
    if (searched === q) return;
    const timer = setTimeout(() => setQ(searched), 250);
    return () => clearTimeout(timer);
  }, [typed, q]);

  // The screen's own filters: the list asks for them, and an export of the screen carries the same.
  const listed = {
    ...(scope ? { scope } : {}),
    ...(severity ? { severity } : {}),
    ...(status ? { status } : {}),
    ...(inspectorId ? { inspectorId } : {}),
    ...(q ? { q } : {}),
  };
  const {
    resource,
    paging,
    first: head,
  } = useCursorList("inspections", "listCorrectiveActions", listed, {
    tableId: TABLE,
    getId: rowId,
  });
  const s = head?.summary;
  const inspectors = head?.inspectors ?? [];
  const rowsOnScreen = resource.rows;
  const exportCorrective = rowsOnScreen
    ? () => ({
        head: [
          t("oversight.export.col.number"),
          t("oversight.corrective.col.finding"),
          t("oversight.drawer.academy.label"),
          t("oversight.export.col.office"),
          t("oversight.corrective.col.severity"),
          t("oversight.corrective.col.raised"),
          t("oversight.corrective.col.replyBy"),
          t("oversight.corrective.col.status"),
          t("oversight.drawer.inspection.inspector"),
        ],
        rows: rowsOnScreen.map((row) => [
          row.number,
          fieldWords.title(row.title),
          text(row.academy.name),
          names.office(row.officeId),
          t(`oversight.finding.severity.${row.severity}`),
          day(row.raisedOn),
          day(row.replyBy),
          row.status === "overdue"
            ? row.overdueDays !== undefined
              ? t("oversight.corrective.status.overdue", { days: row.overdueDays })
              : t("oversight.corrective.status.overduePlain")
            : t(`oversight.corrective.status.${row.status}`),
          text(row.inspector.name),
        ]),
      })
    : null;

  const filters: ResourceFilter[] = [
    ...(offices.length > 1
      ? [
          {
            id: "scope",
            label: t("oversight.scope.label"),
            allLabel: t("oversight.scope.all"),
            options: offices.map((o) => ({ id: o.id, label: text(o.name) })),
            value: scope ?? ALL,
            onChange: (value: string) => set({ scope: value === ALL ? null : value }),
          },
        ]
      : []),
    {
      id: "severity",
      label: t("oversight.corrective.filter.severity"),
      allLabel: t("oversight.corrective.filter.severity.all"),
      options: SEVERITIES.map((x) => ({ id: x, label: t(`oversight.finding.severity.${x}`) })),
      value: severity ?? ALL,
      onChange: (value) => set({ severity: value === ALL ? null : value }),
    },
    {
      id: "status",
      label: t("oversight.corrective.filter.status"),
      allLabel: t("oversight.corrective.filter.status.all"),
      options: [
        { id: "overdue", label: t("oversight.corrective.status.overduePlain") },
        { id: "replied", label: t("oversight.corrective.status.replied") },
        { id: "waiting", label: t("oversight.corrective.status.waiting") },
        { id: "accepted", label: t("oversight.corrective.status.accepted") },
      ],
      value: status ?? ALL,
      onChange: (value) => set({ status: value === ALL ? null : value }),
    },
    {
      id: "inspector",
      label: t("oversight.drawer.inspection.inspector"),
      allLabel: t("oversight.inspections.allInspectors"),
      options: [
        ...inspectors.map((i) => ({ id: i.id, label: text(i.name) })),
        ...(inspectorId && !inspectors.some((i) => i.id === inspectorId)
          ? [{ id: inspectorId, label: inspectorId }]
          : []),
      ],
      value: inspectorId ?? ALL,
      onChange: (value) => set({ inspector: value === ALL ? null : value }),
    },
  ];

  const open = (id: string) => void navigate(`/corrective/${encodeURIComponent(id)}${search}`);
  const rowActions: RowAction<CorrectiveActionRow>[] = [
    { id: "open", label: t("oversight.corrective.open"), onAction: (row) => open(row.id) },
  ];

  return (
    <PageShell variant="list">
      <PageHeader
        actions={
          <ExportMenu
            build={exportCorrective}
            filters={listed}
            session={session}
            surface="corrective"
          />
        }
        description={t("oversight.corrective.subtitle")}
        title={t("oversight.corrective.title")}
      />
      <InspectionsTabs current="corrective" session={session} />

      {s ? (
        <KpiTiles label={t("oversight.corrective.figures")}>
          <KpiTile
            hint={t("oversight.corrective.kpi.open.hint", {
              critical: n(s.bySeverity.critical),
              major: n(s.bySeverity.major),
              minor: n(s.bySeverity.minor),
            })}
            label={t("oversight.corrective.kpi.open")}
            value={n(s.open)}
          />
          <KpiTile
            hint={t("oversight.corrective.kpi.waiting.hint")}
            isSelected={status === "waiting"}
            label={t("oversight.corrective.kpi.waiting")}
            value={n(s.waiting)}
            onPress={() => set({ status: status === "waiting" ? null : "waiting" })}
          />
          <KpiTile
            hint={t("oversight.corrective.kpi.replied.hint")}
            isSelected={status === "replied"}
            label={t("oversight.corrective.kpi.replied")}
            value={n(s.replied)}
            onPress={() => set({ status: status === "replied" ? null : "replied" })}
          />
          <KpiTile
            hint={t("oversight.corrective.kpi.overdue.hint")}
            isSelected={status === "overdue"}
            label={t("oversight.corrective.kpi.overdue")}
            value={n(s.overdue)}
            onPress={() => set({ status: status === "overdue" ? null : "overdue" })}
          />
          <KpiTile
            hint={t("oversight.corrective.kpi.accepted.hint")}
            isSelected={status === "accepted"}
            label={t("oversight.corrective.kpi.accepted")}
            value={n(s.acceptedThisMonth)}
            onPress={() => set({ status: status === "accepted" ? null : "accepted" })}
          />
        </KpiTiles>
      ) : null}

      <ResourceTable
        ariaLabel={t("oversight.corrective.title")}
        columns={columns}
        empty={{
          title: t("oversight.corrective.empty.title"),
          description: t("oversight.corrective.empty.body"),
        }}
        filters={filters}
        getRowId={rowId}
        minWidth={1080}
        noMatchHint={
          resource.total !== undefined && resource.total > 0
            ? t("oversight.corrective.empty.counted", { total: n(resource.total) })
            : t("oversight.corrective.empty.body")
        }
        paging={paging}
        resource={resource}
        rowActions={rowActions}
        onRowAction={(row) => open(row.id)}
        rowTitle={(row) => row.number}
        search={{
          value: typed,
          onChange: setTyped,
          label: t("oversight.corrective.search"),
        }}
        summary={
          resource.total !== undefined
            ? t("oversight.corrective.listed", {
                shown: n(paging.loaded),
                total: n(resource.total),
              })
            : undefined
        }
        tableId={TABLE}
        onClearAll={() => {
          setTyped("");
          setQ("");
          set({ scope: null, severity: null, status: null, inspector: null });
        }}
      />
      <p className="text-xs text-muted">{t("oversight.corrective.neverAChild")}</p>

      {actionId ? (
        <ActionDrawer
          key={actionId}
          actionId={actionId}
          onClose={() => void navigate(`/corrective${search}`)}
        />
      ) : null}
    </PageShell>
  );
}

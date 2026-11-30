import type {
  AuditCheckResult,
  AuditPaper,
  AuditReadArea,
  AuditWorkspace,
  OversightSession,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import {
  useAddAuditNote,
  useAuditWorkspace,
  useIntentKey,
  useShareAuditPapers,
} from "@academorix/oversight-api/react";
import { CircleCheck, CircleDashed, CircleQuestion, Lock, Plus } from "@gravity-ui/icons";
import { Button, ProgressBar } from "@heroui/react";
import { useState } from "react";

import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { ChoiceCards, CountedText } from "@/components/fields/fields";
import { PersonLine, QueryState } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { EmptyState } from "@/components/kit-console/empty-state";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { ActionLink } from "@/components/pressable/pressable";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { useAdminText } from "@/components/settings/audit-text";
import { Block, Field, StateChip, useFail } from "@/components/settings/parts";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { isPersonRefusal } from "@/functions/person.function";
import { settingsHref } from "@/functions/settings-window.function";
import { Code } from "@/components/public-layout/public-layout";

/*
 * The internal auditor's workspace (design canvas, board CcAuditor). Read only and time-boxed:
 * what the access is and why, what may be read and what may not, every page opened today (each
 * one is a line of the audit log), a sample of cases to check against the rule, and working
 * papers that only the auditor sees until they are shared with whoever granted the access.
 */

const READS: readonly AuditReadArea[] = [
  "cases",
  "standards",
  "inspections",
  "approvals",
  "audit_log",
  "reports",
  "safeguarding_by_academy",
  "record_requests",
  "sign_in_settings",
];

function ResultChip({ result }: { result: AuditCheckResult }) {
  const { t } = useI18n();
  const label = t(`oversight.auditor.result.${result}`);
  return result === "matches" ? (
    <StatusChip icon={CircleCheck} label={label} tone="success" />
  ) : result === "question" ? (
    <StatusChip icon={CircleQuestion} label={label} tone="warning" />
  ) : (
    <StatusChip icon={CircleDashed} label={label} tone="default" />
  );
}

function NoteSheet({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const add = useAddAuditNote();
  const wait = useRetryAfter(add.error);
  // One intent per open sheet: a retry after a lost answer replays the first attempt, so a note is
  // written once.
  const intent = useIntentKey();
  const fail = useFail("oversight.settings.error.");
  const [text, setText] = useState("");
  const [result, setResult] = useState<"question" | "done">("question");
  const [invalid, setInvalid] = useState(false);
  const [person, setPerson] = useState(false);
  const save = () => {
    setInvalid(false);
    setPerson(false);
    add.mutate(
      { text, result },
      {
        intentKey: intent,
        onSuccess: () => {
          notify.success(t("oversight.auditor.note.done"));
          onClose();
        },
        onError: (error) =>
          isPersonRefusal(error)
            ? setPerson(true)
            : isApiError(error, "invalid_argument")
              ? setInvalid(true)
              : fail(error),
      },
    );
  };
  return (
    <OverlaySheet
      dirty={text !== ""}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button
            isDisabled={wait.waiting}
            isPending={add.isPending}
            size="sm"
            variant="primary"
            onPress={save}
          >
            {t("oversight.auditor.note.save")}
          </Button>
        </>
      }
      kicker={t("oversight.auditor.papers.title")}
      title={t("oversight.auditor.note.title")}
      onClose={onClose}
    >
      <RateLimitNotice error={add.error} />
      <CountedText
        isRequired
        counter={t("oversight.access.delegate.reasonCounter", {
          count: n(text.length),
          max: n(300),
        })}
        description={t("oversight.auditor.note.hint")}
        errorMessage={
          person
            ? t("oversight.person.refused")
            : invalid
              ? t("oversight.auditor.note.error")
              : undefined
        }
        label={t("oversight.auditor.note.text")}
        max={300}
        rows={4}
        value={text}
        onChange={(v) => {
          setText(v);
          setPerson(false);
        }}
      />
      <ChoiceCards
        columns={2}
        label={t("oversight.auditor.note.result")}
        options={[
          { id: "question", label: t("oversight.auditor.result.question") },
          { id: "done", label: t("oversight.auditor.papers.done") },
        ]}
        value={result}
        onChange={setResult}
      />
    </OverlaySheet>
  );
}

function Papers({ workspace, grantedBy }: { workspace: AuditWorkspace; grantedBy: string }) {
  const { t } = useI18n();
  const { day, time } = useFmt();
  const words = useAdminText("oversight.audit.text.");
  const share = useShareAuditPapers();
  const wait = useRetryAfter(share.error);
  const shareKey = useIntentKey();
  const fail = useFail("oversight.settings.error.");
  const unshared = workspace.papers.some((p) => !p.shared);
  const title = (p: AuditPaper) => ("text" in p.title ? p.title.text : words(p.title));
  return (
    <Block
      aside={
        <Button
          isDisabled={!unshared || wait.waiting}
          isPending={share.isPending}
          size="sm"
          variant="secondary"
          onPress={() =>
            share.mutate(
              {},
              {
                intentKey: shareKey,
                onSuccess: () => notify.success(t("oversight.auditor.papers.shared")),
                onError: fail,
              },
            )
          }
        >
          {t("oversight.auditor.papers.share", { name: grantedBy })}
        </Button>
      }
      title={t("oversight.auditor.papers.title")}
    >
      <RateLimitNotice error={share.error} />
      {workspace.papers.length === 0 ? (
        <EmptyState
          className="py-6"
          title={t("oversight.auditor.papers.empty")}
          why={t("oversight.auditor.papers.emptyWhy")}
        />
      ) : (
        <ul className="space-y-3">
          {workspace.papers.map((p) => (
            <li key={p.id} className="flex flex-wrap items-start justify-between gap-2 text-sm">
              <span className="min-w-0">
                <span className="block font-medium">{title(p)}</span>
                <span className="block text-xs text-muted">
                  {p.shared
                    ? t("oversight.auditor.papers.sharedAt", { day: day(p.at), time: time(p.at) })
                    : t("oversight.auditor.papers.seenByYou", { day: day(p.at), time: time(p.at) })}
                </span>
              </span>
              {p.result === "question" ? (
                <ResultChip result="question" />
              ) : (
                <StateChip label={t("oversight.auditor.papers.done")} tone="done" />
              )}
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}

type SampleRow = AuditWorkspace["sample"]["rows"][number];
const caseOf = (r: SampleRow) => <Code>{r.caseId}</Code>;
const resultOf = (r: SampleRow) => <ResultChip result={r.result} />;

function Body({ workspace, session }: { workspace: AuditWorkspace; session: OversightSession }) {
  const { t, text } = useI18n();
  const { n, date, time } = useFmt();
  const words = useAdminText("oversight.audit.text.");
  const [adding, setAdding] = useState(false);
  const { access } = workspace;
  const left = access.days - access.day;
  const area = (a: AuditReadArea) => t(`oversight.auditor.area.${a}`);
  const sample = workspace.sample;
  const columns: SummaryColumn<SampleRow>[] = [
    {
      id: "case",
      header: t("oversight.auditor.sample.case"),
      cell: caseOf,
    },
    {
      id: "academy",
      header: t("oversight.auditor.sample.academy"),
      cell: (r) => text(r.academy.name),
    },
    { id: "step", header: t("oversight.auditor.sample.step"), cell: (r) => words(r.step) },
    {
      id: "result",
      header: t("oversight.auditor.sample.result"),
      cell: resultOf,
    },
  ];
  return (
    <>
      <Notice kind="info" title={t("oversight.auditor.notice.title", { date: date(access.to) })}>
        {t("oversight.auditor.notice.body")}
      </Notice>

      <div className="grid gap-5 xl:grid-cols-2">
        <Block title={t("oversight.auditor.access.title")}>
          <dl className="grid gap-3 sm:grid-cols-2">
            <Field label={t("oversight.auditor.access.grantedBy")}>
              <PersonLine person={access.grantedBy} />
              <span className="block text-xs text-muted">
                {t("oversight.auditor.access.grantedOn", {
                  date: date(access.grantedOn),
                  approved: text(access.approvedBy.name),
                })}
              </span>
            </Field>
            <Field label={t("oversight.auditor.access.why")}>{words(access.why)}</Field>
            <Field label={t("oversight.auditor.access.window")}>
              {t("oversight.audit.access.now", { from: date(access.from), to: date(access.to) })}
              <span className="block text-xs text-muted">{t("oversight.auditor.access.ends")}</span>
            </Field>
          </dl>
          <ProgressBar
            aria-label={t("oversight.auditor.access.progress")}
            maxValue={access.days}
            size="sm"
            value={access.day}
          >
            <span className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-semibold">
                {t("oversight.auditor.access.left", { left: n(left), days: n(access.days) })}
              </span>
              <span className="text-muted">
                {t("oversight.auditor.access.day", { day: n(access.day) })}
              </span>
            </span>
            <ProgressBar.Track>
              <ProgressBar.Fill />
            </ProgressBar.Track>
          </ProgressBar>
        </Block>

        <Block title={t("oversight.auditor.read.title")}>
          <ul className="flex flex-wrap gap-1.5">
            {READS.filter((a) => workspace.canRead.includes(a)).map((a) => (
              <li key={a}>
                <StateChip label={area(a)} tone="done" />
              </li>
            ))}
          </ul>
          <p className="flex items-center gap-1.5 text-xs font-medium text-muted">
            <Lock aria-hidden className="size-3.5" />
            {t("oversight.auditor.read.not")}
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {READS.filter((a) => workspace.notInAccess.includes(a)).map((a) => (
              <li key={a}>
                <StateChip label={area(a)} tone="off" />
              </li>
            ))}
          </ul>
        </Block>
      </div>

      <Block
        aside={<span className="text-sm text-muted">{n(workspace.readsToday.length)}</span>}
        title={t("oversight.auditor.today.title")}
      >
        {workspace.readsToday.length === 0 ? (
          <EmptyState
            className="py-6"
            title={t("oversight.auditor.today.empty")}
            why={t("oversight.auditor.today.emptyWhy")}
          />
        ) : (
          <ul className="space-y-2.5 text-sm">
            {workspace.readsToday.map((r) => (
              <li
                key={r.at}
                className="grid grid-cols-[3.25rem_minmax(0,1fr)_auto] items-start gap-x-3"
              >
                <span className="text-muted tabular-nums" dir="ltr">
                  {time(r.at)}
                </span>
                <span className="min-w-0">
                  <span className="block font-medium">{words(r.what)}</span>
                  {r.detail ? (
                    <span className="block text-xs text-muted">{words(r.detail)}</span>
                  ) : null}
                </span>
                <StateChip label={t("oversight.auditor.today.logged")} tone="done" />
              </li>
            ))}
          </ul>
        )}
      </Block>

      <Block
        aside={
          <Button size="sm" variant="secondary" onPress={() => setAdding(true)}>
            <Plus aria-hidden className="size-4" />
            {t("oversight.auditor.note.title")}
          </Button>
        }
        title={t("oversight.auditor.sample.title", { size: n(sample.size) })}
      >
        <SummaryTable
          caption={t("oversight.auditor.sample.title", { size: n(sample.size) })}
          columns={columns}
          getRowId={(r) => r.caseId}
          minWidth={620}
          rows={sample.rows}
        />
        <p className="text-xs text-muted">
          {t("oversight.auditor.sample.checked", {
            checked: n(sample.checked),
            size: n(sample.size),
          })}
        </p>
      </Block>

      <Papers grantedBy={text(access.grantedBy.name)} workspace={workspace} />

      {adding ? <NoteSheet onClose={() => setAdding(false)} /> : null}
      {session.can.viewAudit ? (
        <p className="text-sm">
          <ActionLink href={settingsHref("audit")}>{t("oversight.auditor.openLog")}</ActionLink>
        </p>
      ) : null}
    </>
  );
}

export function AuditorScreen({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const workspace = useAuditWorkspace();
  return (
    <PageShell variant="list">
      <PageHeader
        description={t("oversight.auditor.description", { name: text(session.official.name) })}
        title={t("oversight.nav.audit")}
      />
      <QueryState query={workspace} rows={10}>
        {(w) => <Body session={session} workspace={w} />}
      </QueryState>
    </PageShell>
  );
}

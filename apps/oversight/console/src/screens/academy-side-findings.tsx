import {
  isApiError,
  type AcademyFinding,
  type AcademyFindingRow,
  type AcademyFindings,
  type FileRef,
} from "@academorix/oversight-api";
import {
  useAcademyFinding,
  useAcademyFindings,
  useDeleteFile,
  useIntentKey,
  useReplyToFinding,
} from "@academorix/oversight-api/react";
import { FileText, Xmark } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";

import {
  SideState,
  useAcademyLine,
  useAcademySideContext,
} from "@/components/academy-side-kit/academy-side-kit";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { SeverityChip, useFieldWords } from "@/components/field-kit/field-kit";
import { CountedText } from "@/components/fields/fields";
import { FileUpload } from "@/components/file-upload/file-upload";
import { Fact, Facts, Panel, PersonLine, QueryState } from "@/components/kit/kit";
import { EmptyState } from "@/components/kit-console/empty-state";
import { IconButton } from "@/components/kit-console/icon-button";
import { PageHeader } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { Notice } from "@/components/notice/notice";
import { Pressable } from "@/components/pressable/pressable";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { isPersonRefusal } from "@/functions/person.function";
import { Code } from "@/components/public-layout/public-layout";

/*
 * The academy's side: findings (design canvas, board AcFinding). What the inspector found and
 * what the academy must answer, by when; the reply is words, a photo of the place and a document.
 * A photo with a person in it is never added: it is checked by the server before the reply goes,
 * and says so. A reply moves the officials' corrective action to "replied". Nothing is uploaded
 * in the demo: a chosen file is its name and kind.
 */

const STATE_TONE = {
  needs_reply: "waiting",
  overdue: "problem",
  reply_sent: "done",
  closed: "quiet",
} as const;

function StateChip({ row }: { row: Pick<AcademyFindingRow, "state" | "overdueDays"> }) {
  const { t, td } = useI18n();
  return (
    <SideState
      label={
        row.state === "overdue"
          ? t("oversight.academySide.findings.state.overdue", { days: row.overdueDays ?? 0 })
          : td(`oversight.academySide.findings.state.${row.state}`, "")
      }
      tone={STATE_TONE[row.state]}
    />
  );
}

function LastReport({ report }: { report: NonNullable<AcademyFindings["lastReport"]> }) {
  const { t, text } = useI18n();
  const { date, n } = useFmt();
  const words = useFieldWords();
  const side = useAcademySideContext();
  return (
    <Panel title={t("oversight.academySide.findings.report.title")}>
      <Facts>
        <Fact label={t("oversight.academySide.findings.report.visit")}>
          {t("oversight.academySide.findings.report.visitValue", {
            kind: words.kind(report.kind),
            branch: text(report.branch),
            date: date(report.date),
          })}
        </Fact>
        <Fact label={t("oversight.academySide.findings.report.inspector")}>
          <PersonLine
            detail={`${report.inspector.office ? `${text(report.inspector.office)} · ` : ""}${side.authority.shortName}`}
            person={report.inspector}
          />
        </Fact>
        <Fact label={t("oversight.academySide.findings.report.received")}>
          {t("oversight.academySide.findings.report.receivedOn", { date: date(report.receivedOn) })}
        </Fact>
        <Fact label={t("oversight.academySide.findings.report.items")}>
          {t("oversight.academySide.findings.report.counts", {
            items: n(report.items),
            met: n(report.met),
            notMet: n(report.notMet),
            notSeen: n(report.notSeen),
          })}
        </Fact>
      </Facts>
    </Panel>
  );
}

/*
 * The table cells that draw markup are components of their own, defined once here (a component defined
 * inside a screen is a new component on every render). Each cell reads its words and formats where it is drawn.
 */

function FindingCell({ row }: { row: AcademyFindingRow }) {
  const words = useFieldWords();
  return (
    <Pressable
      className="block min-w-0 text-start font-medium"
      href={`/academy-side/findings/${row.id}`}
      look="text"
    >
      {words.title({ key: row.title })}
      <span className="block text-xs font-normal text-muted">
        <Code>{row.number}</Code>
      </span>
    </Pressable>
  );
}
const findingOf = (f: AcademyFindingRow) => <FindingCell row={f} />;
const severityOf = (f: AcademyFindingRow) => <SeverityChip severity={f.severity} />;

function ReplyByCell({ row }: { row: AcademyFindingRow }) {
  const { t } = useI18n();
  const { date, n } = useFmt();
  return (
    <span className="block">
      {date(row.replyBy)}
      {row.state === "needs_reply" ? (
        <span className="block text-xs text-muted">
          {t("oversight.academySide.findings.daysLeft", { days: n(row.daysLeft) })}
        </span>
      ) : null}
    </span>
  );
}
const replyByOf = (f: AcademyFindingRow) => <ReplyByCell row={f} />;
const findingStateOf = (f: AcademyFindingRow) => <StateChip row={f} />;

export function AcademySideFindingsScreen() {
  const { t } = useI18n();
  const findings = useAcademyFindings();
  const columns: SummaryColumn<AcademyFindingRow>[] = [
    {
      id: "finding",
      header: t("oversight.academySide.findings.col.finding"),
      cell: findingOf,
    },
    {
      id: "severity",
      header: t("oversight.academySide.findings.col.severity"),
      cell: severityOf,
    },
    {
      id: "by",
      header: t("oversight.academySide.findings.col.replyBy"),
      cell: replyByOf,
    },
    {
      id: "state",
      header: t("oversight.academySide.findings.col.status"),
      cell: findingStateOf,
    },
  ];
  return (
    <div className="space-y-5">
      <PageHeader
        description={t("oversight.academySide.findings.description")}
        title={t("oversight.academySide.nav.findings")}
      />
      <QueryState query={findings} rows={8}>
        {(data) => (
          <>
            {data.lastReport ? <LastReport report={data.lastReport} /> : null}
            {data.findings.length === 0 ? (
              <EmptyState
                title={t("oversight.academySide.findings.empty.title")}
                why={t("oversight.academySide.findings.empty.why")}
              />
            ) : (
              <Panel title={t("oversight.academySide.findings.list")}>
                <SummaryTable
                  caption={t("oversight.academySide.findings.list")}
                  columns={columns}
                  getRowId={(f) => f.id}
                  minWidth={620}
                  rows={data.findings}
                />
              </Panel>
            )}
          </>
        )}
      </QueryState>
    </div>
  );
}

/* ------------------------------------------------------------------------ one finding */

/** A file of the reply that is clean: a photo of the place or a document, named by its `fileId`. */
interface PickedFile {
  fileId: string;
  name: string;
  kind: "photo" | "document";
}

/** The most files a reply carries. */
const MAX_FILES = 5;

function ReplyForm({ finding }: { finding: AcademyFinding }) {
  const { t, text, td } = useI18n();
  const { n } = useFmt();
  const navigate = useNavigate();
  const side = useAcademySideContext();
  const reply = useReplyToFinding();
  const remove = useDeleteFile();
  // One key for this reply: a press after a failure nobody saw replays the first, never sends twice.
  const intent = useIntentKey();
  const [what, setWhat] = useState("");
  const [files, setFiles] = useState<PickedFile[]>([]);
  // A new control after a file joined the list, so the next one is chosen on a clean row.
  const [slot, setSlot] = useState({ photo: 0, document: 0 });
  const [refused, setRefused] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [person, setPerson] = useState(false);
  const authority = side.authority.shortName;

  const added = (kind: PickedFile["kind"]) => (file: FileRef | null) => {
    if (!file) return;
    setRefused(null);
    setFiles((all) => [...all, { fileId: file.fileId, name: file.name, kind }]);
    setSlot((s) => ({ ...s, [kind]: s[kind] + 1 }));
  };
  const drop = (file: PickedFile) => {
    setFiles((all) => all.filter((x) => x !== file));
    // A file the reply no longer carries is deleted (best effort: nothing refers to it yet).
    remove.mutate({ fileId: file.fileId }, { onError: () => undefined });
  };

  const send = () => {
    if (what.trim() === "") {
      setMissing(true);
      return;
    }
    setPerson(false);
    reply.mutate(
      {
        findingId: finding.id,
        text: what,
        files: files.map((f) => ({ name: f.name, kind: f.kind, fileId: f.fileId })),
      },
      {
        intentKey: intent,
        onSuccess: () => notify.success(t("oversight.academySide.findings.reply.sent")),
        onError: (error) => {
          if (isPersonRefusal(error)) setPerson(true);
          else if (isApiError(error, "invalid_argument") && error.reason === "person_in_photo")
            setRefused("");
          else notify.error(t("oversight.state.error.title"));
        },
      },
    );
  };

  return (
    <div className="space-y-4">
      <CountedText
        counter={t("oversight.academySide.findings.reply.counter", {
          count: n(what.length),
          max: n(finding.maxLength),
          authority,
        })}
        errorMessage={
          person
            ? t("oversight.person.refused")
            : missing && what.trim() === ""
              ? t("oversight.academySide.findings.reply.required")
              : undefined
        }
        label={t("oversight.academySide.findings.reply.label")}
        max={finding.maxLength}
        value={what}
        onChange={(v) => {
          setWhat(v);
          setMissing(false);
          setPerson(false);
        }}
      />
      <section aria-labelledby="finding-evidence" className="space-y-2">
        <h3 className="text-sm font-semibold" id="finding-evidence">
          {t("oversight.academySide.findings.evidence")}
        </h3>
        {files.length > 0 ? (
          <ul className="space-y-1.5">
            {files.map((f) => (
              <li
                key={f.fileId}
                className="flex items-center justify-between gap-2 rounded-control bg-surface-secondary px-3 py-2 text-sm"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <FileText aria-hidden className="size-4 shrink-0" />
                  <bdi className="truncate" dir="ltr">
                    {f.name}
                  </bdi>
                  <span className="text-xs text-muted">
                    {td(`oversight.academySide.findings.file.${f.kind}`, "")}
                  </span>
                </span>
                <IconButton
                  label={t("oversight.academySide.findings.file.remove", { name: f.name })}
                  onPress={() => drop(f)}
                >
                  <Xmark aria-hidden className="size-4" />
                </IconButton>
              </li>
            ))}
          </ul>
        ) : null}
        {files.length < MAX_FILES ? (
          <div className="space-y-3">
            <FileUpload
              key={`photo-${slot.photo}`}
              hint={t("oversight.academySide.findings.addHint")}
              label={t("oversight.academySide.findings.addPhoto")}
              purpose="visit_photo"
              showLabel
              onChange={added("photo")}
            />
            <FileUpload
              key={`document-${slot.document}`}
              label={t("oversight.academySide.findings.addDocument")}
              purpose="evidence_document"
              showLabel
              onChange={added("document")}
            />
          </div>
        ) : (
          <p className="text-xs text-muted">
            {t("oversight.academySide.findings.maxFiles", { max: n(MAX_FILES) })}
          </p>
        )}
        {refused !== null ? (
          <Notice
            kind="warning"
            role="alert"
            title={t("oversight.academySide.findings.refused.title")}
          >
            {refused ? <bdi dir="ltr">{refused}</bdi> : null}{" "}
            {t("oversight.academySide.findings.refused.body")}
          </Notice>
        ) : null}
      </section>
      <p className="text-xs text-muted">
        {t("oversight.academySide.findings.reply.goes", {
          authority,
          name: text(finding.inspector.name),
        })}
      </p>
      <div className="flex flex-wrap justify-end gap-2 border-t border-separator pt-3">
        <Button size="sm" variant="ghost" onPress={() => void navigate("/academy-side/findings")}>
          {t("oversight.overlay.cancel")}
        </Button>
        <Button isPending={reply.isPending} size="sm" variant="primary" onPress={send}>
          {t("oversight.academySide.findings.reply.send")}
        </Button>
      </div>
    </div>
  );
}

export function AcademySideFindingScreen() {
  const { t, text } = useI18n();
  const { date, time, n } = useFmt();
  const words = useFieldWords();
  const line = useAcademyLine();
  const side = useAcademySideContext();
  const { findingId } = useParams<{ findingId: string }>();
  const query = useAcademyFinding(findingId ?? null);
  const authority = side.authority.shortName;
  return (
    <div className="space-y-5">
      <QueryState query={query} rows={8}>
        {(f) => (
          <>
            <SubPageHeader
              fallback="/academy-side/findings"
              title={words.title({ key: f.title })}
            />
            <Panel
              aside={<StateChip row={f} />}
              title={t("oversight.academySide.findings.detail.title", { number: f.number })}
            >
              <div className="space-y-3">
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <SeverityChip severity={f.severity} />
                  <span className="text-muted">
                    {t("oversight.academySide.findings.detail.line", {
                      date: date(f.replyBy),
                      days: f.replyWithinDays,
                    })}
                  </span>
                </p>
                <Facts>
                  <Fact label={t("oversight.academySide.findings.detail.inspector")}>
                    <PersonLine
                      detail={`${f.inspector.office ? `${text(f.inspector.office)} · ` : ""}${authority}`}
                      person={f.inspector}
                    />
                  </Fact>
                  <Fact label={t("oversight.academySide.findings.detail.raised")}>
                    {date(f.raisedOn)}
                    {f.branch ? ` · ${text(f.branch)}` : ""}
                  </Fact>
                  <Fact label={t("oversight.academySide.findings.detail.standard")}>
                    <bdi dir="ltr">{f.standard}</bdi>
                  </Fact>
                </Facts>
                <section aria-labelledby="finding-saw" className="space-y-1">
                  <h3 className="text-sm font-semibold" id="finding-saw">
                    {t("oversight.academySide.findings.saw")}
                  </h3>
                  <p className="text-sm">
                    {f.saw.text ?? (f.saw.line ? line(f.saw.line) : words.title({ key: f.title }))}
                  </p>
                  {f.saw.photo ? (
                    <p className="text-xs text-muted">
                      {t("oversight.academySide.findings.photo", {
                        name: text(f.saw.photo.by.name),
                        date: date(f.saw.photo.at),
                        time: time(f.saw.photo.at),
                        count: n(f.photos),
                      })}
                    </p>
                  ) : null}
                </section>
                {f.state === "overdue" ? (
                  <Notice
                    kind="danger"
                    title={t("oversight.academySide.findings.overdue.title", {
                      date: date(f.replyBy),
                    })}
                  >
                    {t("oversight.academySide.findings.overdue.body", { authority })}
                  </Notice>
                ) : null}
              </div>
            </Panel>
            <Panel title={t("oversight.academySide.findings.reply.title")}>
              {f.reply ? (
                <div className="space-y-3">
                  <Notice
                    kind="success"
                    title={t("oversight.academySide.findings.reply.done", {
                      date: date(f.reply.sentOn),
                      authority,
                    })}
                  >
                    {t("oversight.academySide.findings.reply.usually", { authority })}
                  </Notice>
                  <p className="text-sm">
                    {f.reply.text ?? (f.reply.line ? words.story(f.reply.line) : "")}
                  </p>
                  {f.reply.files.length > 0 ? (
                    <ul className="space-y-1 text-sm">
                      {f.reply.files.map((file) => (
                        <li key={file.name} className="flex items-center gap-2">
                          <FileText aria-hidden className="size-4" />
                          <bdi dir="ltr">{file.name}</bdi>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : f.can.reply ? (
                <ReplyForm finding={f} />
              ) : (
                <p className="text-sm text-muted">
                  {t("oversight.academySide.findings.reply.ownerOnly")}
                </p>
              )}
            </Panel>
          </>
        )}
      </QueryState>
    </div>
  );
}

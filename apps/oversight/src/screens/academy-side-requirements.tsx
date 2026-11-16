import {
  isApiError,
  type AcademyRequirementRow,
  type RequirementDetail,
  type RequirementDue,
  type RequirementGroup,
} from "@academorix/oversight-api";
import {
  useAcademyRequirement,
  useAcademyRequirements,
  useSendAcademyRequirement,
} from "@academorix/oversight-api/react";
import { ArrowUpFromLine, Check, CircleCheck, FileText } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { Segment } from "@heroui-pro/react/segment";
import { DropZone } from "@heroui-pro/react/drop-zone";
import { useState } from "react";
import { useSearchParams } from "react-router";

import {
  SidePerson,
  SideState,
  useAcademyLine,
  useAcademySideContext,
} from "@/components/academy-side-kit";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { ChoiceCards } from "@/components/fields";
import { Fact, Facts, Panel, QueryState } from "@/components/kit";
import { PageHeader } from "@/components/kit-console/page-header";
import { Notice } from "@/components/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay";
import { ActionLink } from "@/components/pressable";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { notify } from "@/lib/notify";

/*
 * The academy's side: requirements (design canvas, board AcRequirements). What an authority, a
 * federation, a provider or the law asks of the academy, each one saying who asked and by when;
 * evidence the academy already holds is offered again, so it is sent once. A requirement opens in
 * a sheet named in the address (`?open=`): a document to send (reusing the copy sent to the
 * payment provider, for the owner; an admin has no money permission), a rule that is coming, or
 * what was sent. Nothing is uploaded: a file is chosen on the device and only its name is kept.
 */

type Filter = "all" | RequirementGroup["rows"][number]["state"];
const FILTERS: readonly Filter[] = ["all", "needs_you", "in_review", "approved", "coming"];

function useDue() {
  const { t, td } = useI18n();
  const { date } = useFmt();
  return (due: RequirementDue) =>
    due.kind === "date"
      ? date(due.date)
      : due.kind === "from"
        ? t("oversight.academySide.req.due.from", { date: date(due.date) })
        : td(`oversight.academySide.req.due.${due.kind}`, "");
}

const ACTIONS = {
  add: "oversight.academySide.req.action.add",
  renew: "oversight.academySide.req.action.renew",
  view: "oversight.academySide.req.action.view",
  what_changes: "oversight.academySide.req.action.whatChanges",
} as const;

function GroupBlock({
  group,
  filter,
  onOpen,
}: {
  group: RequirementGroup;
  filter: Filter;
  onOpen: (id: string) => void;
}) {
  const { t, text, td } = useI18n();
  const line = useAcademyLine();
  const due = useDue();
  const { n } = useFmt();
  const rows = group.rows.filter((r) => filter === "all" || r.state === filter);
  const showApproved = filter === "all" || filter === "approved";
  if (rows.length === 0 && !(showApproved && group.hiddenApproved > 0)) return null;

  const title = group.title
    ? text(group.title)
    : td(`oversight.academySide.group.${group.key}`, "");
  const sub = group.summary
    ? line(group.summary)
    : td(`oversight.academySide.group.${group.key}.line`, "", {
        count: n(group.total),
        inReview: n(group.inReview),
      });

  const columns: SummaryColumn<AcademyRequirementRow>[] = [
    {
      id: "requirement",
      header: t("oversight.academySide.req.col.requirement"),
      cell: (r) => (
        <span className="block min-w-0">
          <span className="block font-medium">{line(r.title)}</span>
          {r.detail ? (
            <span className="block text-xs font-normal text-muted">{line(r.detail)}</span>
          ) : null}
        </span>
      ),
    },
    {
      id: "pillar",
      header: t("oversight.academySide.req.col.pillar"),
      cell: (r) => (
        <span className="block">
          {r.pillar ? td(`oversight.pillar.${r.pillar}`, "") : ""}
          <span className="block text-xs text-muted">
            {td(`oversight.academySide.req.source.${r.source}`, "")}
          </span>
        </span>
      ),
    },
    { id: "due", header: t("oversight.academySide.req.col.due"), cell: (r) => due(r.due) },
    {
      id: "state",
      header: t("oversight.academySide.req.col.status"),
      cell: (r) => (
        <span className="block">
          <SideState
            label={td(`oversight.academySide.req.state.${r.state}`, "")}
            tone={
              r.state === "approved"
                ? "done"
                : r.state === "needs_you"
                  ? "problem"
                  : r.state === "in_review"
                    ? "waiting"
                    : "quiet"
            }
          />
          {r.stateNote ? (
            <span className="mt-1 block text-xs font-normal text-muted">{line(r.stateNote)}</span>
          ) : null}
        </span>
      ),
    },
    {
      id: "action",
      header: t("oversight.academySide.req.col.action"),
      align: "end",
      cell: (r) =>
        r.action === "none" ? null : r.action === "see_sent" ? (
          <ActionLink href="/academy-side/share">
            {t("oversight.academySide.req.action.seeSent")}
          </ActionLink>
        ) : (
          <Button
            size="sm"
            variant={r.action === "add" ? "primary" : "secondary"}
            onPress={() => onOpen(r.id)}
          >
            {t(ACTIONS[r.action])}
          </Button>
        ),
    },
  ];

  return (
    <Panel
      aside={<span className="flex flex-wrap items-center gap-2 text-xs text-muted">{sub}</span>}
      title={title}
    >
      {rows.length > 0 ? (
        <SummaryTable
          caption={title}
          columns={columns}
          getRowId={(r) => r.id}
          minWidth={760}
          rows={rows}
        />
      ) : null}
      {showApproved && group.hiddenApproved > 0 ? (
        <p className="mt-3 text-sm text-muted">
          {t("oversight.academySide.req.moreApproved", { count: group.hiddenApproved })}
        </p>
      ) : null}
    </Panel>
  );
}

/* --------------------------------------------------------------------------------- the sheet */

function FileChoice({ onPick, name }: { onPick: (name: string) => void; name: string }) {
  const { t } = useI18n();
  return (
    <div className="space-y-2">
      <DropZone.Root>
        <DropZone.Area aria-label={t("oversight.academySide.req.drop")}>
          <DropZone.Icon>
            <ArrowUpFromLine aria-hidden className="size-5" />
          </DropZone.Icon>
          <DropZone.Label>{t("oversight.academySide.req.drop")}</DropZone.Label>
          <DropZone.Description>{t("oversight.academySide.req.dropHint")}</DropZone.Description>
          <DropZone.Trigger>{t("oversight.academySide.req.choose")}</DropZone.Trigger>
        </DropZone.Area>
        <DropZone.Input
          accept=".pdf,.jpg,.jpeg,.png"
          onSelect={(files: FileList) => {
            const file = files.item(0);
            if (file) onPick(file.name);
          }}
        />
      </DropZone.Root>
      {name ? (
        <p className="flex items-center gap-2 text-sm">
          <FileText aria-hidden className="size-4" />
          <bdi dir="ltr">{name}</bdi>
        </p>
      ) : null}
    </div>
  );
}

function SendBody({ detail, onDone }: { detail: RequirementDetail; onDone: () => void }) {
  const { t, text, td, format } = useI18n();
  const { date, list, n } = useFmt();
  const side = useAcademySideContext();
  const send = useSendAcademyRequirement();
  const [source, setSource] = useState<"reuse" | "upload">(detail.reuse ? "reuse" : "upload");
  const [fileName, setFileName] = useState("");
  const [typeError, setTypeError] = useState(false);
  const reuse = detail.reuse;
  const authority = side.authority.shortName;

  const submit = () => {
    setTypeError(false);
    send.mutate(
      {
        requirementId: detail.id,
        source,
        fileName: source === "upload" ? fileName : undefined,
      },
      {
        onSuccess: () => {
          notify.success(t("oversight.academySide.req.sent", { authority }));
          onDone();
        },
        onError: (error) => {
          if (isApiError(error, "invalid_argument")) setTypeError(true);
          else notify.error(t("oversight.state.error.title"));
        },
      },
    );
  };
  const canSend = source === "reuse" ? reuse !== null : fileName !== "";

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        {detail.currentEnds
          ? t("oversight.academySide.req.askedByEnds", {
              authority,
              date: date(detail.currentEnds),
            })
          : t("oversight.academySide.req.askedBy", { authority })}
      </p>

      {detail.reuseBlocked ? (
        <Notice kind="warning" title={t("oversight.academySide.req.blocked.title")}>
          {t("oversight.academySide.req.blocked.body", {
            names: list(detail.reuseBlocked.by.map((p) => text(p.name))),
          })}
        </Notice>
      ) : null}

      {reuse ? (
        <>
          <Notice
            title={t("oversight.academySide.req.reuse.title", {
              date: date(reuse.sentOn),
              authority,
            })}
          >
            {t("oversight.academySide.req.reuse.body", {
              authority,
              date: detail.currentEnds ? date(detail.currentEnds) : "",
            })}
          </Notice>
          <ChoiceCards
            label={t("oversight.academySide.req.which")}
            options={[
              {
                id: "reuse",
                label: t("oversight.academySide.req.reuse.option"),
                description: t("oversight.academySide.req.reuse.optionBody", { authority }),
              },
              {
                id: "upload",
                label: t("oversight.academySide.req.upload.option"),
                description: t("oversight.academySide.req.upload.optionBody"),
              },
            ]}
            value={source}
            onChange={setSource}
          />
        </>
      ) : null}

      {source === "reuse" && reuse ? (
        <section className="space-y-3 rounded-surface bg-surface-secondary p-4">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <FileText aria-hidden className="size-4" />
            <bdi dir="ltr">{reuse.fileName}</bdi>
          </p>
          <p className="text-xs text-muted">
            {t("oversight.academySide.req.reuse.file", {
              pages: reuse.pages,
              date: date(reuse.sentOn),
              by: text(reuse.sentBy.name),
              approved: date(reuse.approvedOn),
            })}
          </p>
          <Facts>
            <Fact label={t("oversight.academySide.req.reuse.cover")}>
              {t("oversight.academySide.req.reuse.coverValue", {
                amount: format.money({ amountMinor: reuse.coverMinor, currency: reuse.currency }),
              })}
            </Fact>
            <Fact label={t("oversight.academySide.req.reuse.valid")}>
              {t("oversight.academySide.req.reuse.validValue", {
                from: date(reuse.validFrom),
                to: date(reuse.validTo),
              })}
            </Fact>
            <Fact label={t("oversight.academySide.req.reuse.activities")}>
              {list(reuse.activities.map((s) => td(`oversight.sport.${s}`, s)))}
            </Fact>
            <Fact label={t("oversight.academySide.req.reuse.branches")}>
              {list(reuse.branches.map((b) => text(b)))}
            </Fact>
          </Facts>
          <section aria-labelledby="req-checks" className="space-y-1.5">
            <h3 className="text-sm font-semibold" id="req-checks">
              {t("oversight.academySide.req.checks", {
                authority,
                met: reuse.checks.filter((c) => c.met).length,
                total: reuse.checks.length,
              })}
            </h3>
            <ul className="space-y-1 text-sm">
              {reuse.checks.map((c) => (
                <li key={c.key} className="flex items-center gap-2">
                  <Check aria-hidden className="size-4 shrink-0 text-success" />
                  {td(`oversight.academySide.req.check.${c.key}`, "")}
                </li>
              ))}
            </ul>
          </section>
        </section>
      ) : (
        <>
          <FileChoice name={fileName} onPick={setFileName} />
          {typeError ? (
            <p className="text-sm text-danger" role="alert">
              {t("oversight.academySide.req.fileType")}
            </p>
          ) : null}
        </>
      )}

      <p className="text-xs text-muted">
        {t("oversight.academySide.req.links", { authority, minutes: n(5) })}
      </p>
      <div className="flex flex-wrap justify-end gap-2 border-t border-separator pt-3">
        <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
        <Button
          isDisabled={!canSend}
          isPending={send.isPending}
          size="sm"
          variant="primary"
          onPress={submit}
        >
          {t("oversight.academySide.req.send", { authority })}
        </Button>
      </div>
    </div>
  );
}

function RequirementSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, text } = useI18n();
  const { date, time } = useFmt();
  const query = useAcademyRequirement(id);
  const side = useAcademySideContext();
  const line = useAcademyLine();
  const authority = side.authority.shortName;
  return (
    <OverlaySheet
      kicker={t("oversight.academySide.nav.requirements")}
      title={query.data ? line(query.data.title) : t("oversight.academySide.nav.requirements")}
      width="narrow"
      onClose={onClose}
    >
      <QueryState query={query} rows={6}>
        {(detail) => {
          if (detail.mode === "send") return <SendBody detail={detail} onDone={onClose} />;
          if (detail.mode === "coming" && detail.coming) {
            const c = detail.coming;
            return (
              <div className="space-y-4">
                <p className="text-sm text-muted">
                  {t("oversight.academySide.req.coming.asked", {
                    authority,
                    version: c.version,
                    date: date(c.publishedOn),
                  })}
                </p>
                <Facts>
                  <Fact label={t("oversight.academySide.req.coming.today")}>
                    {t("oversight.academySide.req.coming.every", { years: c.todayEvery })}
                  </Fact>
                  <Fact label={t("oversight.academySide.req.coming.from", { date: date(c.from) })}>
                    {t("oversight.academySide.req.coming.everyGrace", {
                      years: c.fromEvery,
                      days: c.graceDays,
                      date: date(c.graceTo),
                    })}
                  </Fact>
                  <Fact label={t("oversight.academySide.req.coming.staff")}>
                    {t("oversight.academySide.req.coming.staffValue", {
                      count: c.staffToRenew.count,
                      of: c.staffToRenew.of,
                      date: date(c.staffToRenew.by),
                    })}
                  </Fact>
                </Facts>
                <Notice title={t("oversight.academySide.req.coming.nothing")}>
                  {t("oversight.academySide.req.coming.score", {
                    date: date(c.graceTo),
                    version: c.version,
                  })}
                </Notice>
                <ActionLink href="/academy-side/requirements?state=coming">
                  {t("oversight.academySide.req.coming.see", { count: c.staffToRenew.count })}
                </ActionLink>
              </div>
            );
          }
          if (detail.mode === "in_review")
            return (
              <div className="space-y-3">
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <CircleCheck aria-hidden className="size-4 text-success" />
                  {detail.sent
                    ? t("oversight.academySide.req.inReview.sent", {
                        authority,
                        time: time(detail.sent.at),
                        reused: detail.sent.reused ? 1 : 0,
                      })
                    : t("oversight.academySide.req.inReview.waiting", { authority })}
                </p>
                <p className="text-sm text-muted">
                  {t("oversight.academySide.req.inReview.usually", {
                    authority,
                    days: detail.answerWithinDays,
                  })}
                  {detail.currentEnds
                    ? ` ${t("oversight.academySide.req.inReview.stays", { date: date(detail.currentEnds) })}`
                    : ""}
                </p>
                {detail.sent ? (
                  <p className="text-xs text-muted">
                    <bdi dir="ltr">{detail.sent.fileName}</bdi>
                  </p>
                ) : null}
                <p className="text-xs text-muted">
                  {t("oversight.academySide.req.inReview.activity")}
                </p>
              </div>
            );
          return (
            <div className="space-y-3">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <CircleCheck aria-hidden className="size-4 text-success" />
                {t("oversight.academySide.req.approved", { authority: text(detail.askedBy) })}
              </p>
              <SidePerson person={side.viewer} />
            </div>
          );
        }}
      </QueryState>
    </OverlaySheet>
  );
}

/* ---------------------------------------------------------------------------------- the page */

export function AcademySideRequirementsScreen() {
  const { t, td } = useI18n();
  const { n } = useFmt();
  const side = useAcademySideContext();
  const reqs = useAcademyRequirements();
  const [params, setParams] = useSearchParams();
  const filter = FILTERS.find((f) => f === params.get("state")) ?? "all";
  const open = params.get("open");

  const set = (patch: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v === null) out.delete(k);
          else out.set(k, v);
        }
        return out;
      },
      { replace: true },
    );

  return (
    <div className="space-y-5">
      <PageHeader
        description={t("oversight.academySide.req.description", {
          academy: side.academy.name.en,
        })}
        title={t("oversight.academySide.nav.requirements")}
      />
      <QueryState query={reqs} rows={8}>
        {(data) => (
          <>
            <div className="-mx-1 max-w-full overflow-x-auto px-1 pb-1">
              <Segment
                aria-label={t("oversight.academySide.req.filter")}
                selectedKey={filter}
                size="sm"
                onSelectionChange={(key) => set({ state: key === "all" ? null : String(key) })}
              >
                {FILTERS.map((f) => {
                  const count =
                    f === "all"
                      ? data.counts.all
                      : data.counts[
                          f === "needs_you" ? "needsYou" : f === "in_review" ? "inReview" : f
                        ];
                  return (
                    <Segment.Item key={f} id={f}>
                      {t("oversight.academySide.req.filterItem", {
                        label: td(`oversight.academySide.req.filter.${f}`, ""),
                        count: n(count),
                      })}
                    </Segment.Item>
                  );
                })}
              </Segment>
            </div>
            <div className="space-y-4">
              {data.groups.map((g) => (
                <GroupBlock
                  key={g.key}
                  filter={filter}
                  group={g}
                  onOpen={(id) => set({ open: id })}
                />
              ))}
            </div>
          </>
        )}
      </QueryState>
      {open ? <RequirementSheet id={open} onClose={() => set({ open: null })} /> : null}
    </div>
  );
}

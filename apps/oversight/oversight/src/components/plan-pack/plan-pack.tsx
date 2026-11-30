import type {
  ProposedModule,
  VisitKind,
  VisitPackProposal,
  VisitPackProposalQuery,
} from "@academorix/oversight-api";
import { useVisitPackProposal } from "@academorix/oversight-api/react";
import { MODULE_REASON } from "@academorix/oversight-api/checklist";
import { holdsAPerson } from "@academorix/oversight-api/privacy";
import { Ellipsis, ListCheck } from "@gravity-ui/icons";
import { Button, Dropdown, Label } from "@heroui/react";
import { useId, useMemo, useState } from "react";

import { CountedText } from "@/components/fields/fields";
import { Fact, Facts, QueryState } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { IconButton } from "@/components/kit-console/icon-button";
import { LockedReason } from "@/components/kit-console/inline-help";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { MenuButton } from "@/components/menu-button/menu-button";
import { Notice } from "@/components/notice/notice";
import { Picker } from "@/components/picker/picker";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  addableAfter,
  applyChange,
  packDiff,
  previewKeys,
  reasonProblemOf,
  undoChange,
  type PendingChange,
} from "@/functions/plan-pack.function";

/*
 * The checklist pack of a visit, in the plan sheet (design canvas, board CcInspectionPlan "the module proposal
 * and the reason sheet"): the pack the system proposes for this academy's branch and this kind of visit, with
 * why each module is there, which version it is and what decides the version (the day of the visit), and the
 * supervisor's changes. A change is a module added or taken out and its reason is REQUIRED (10 to 500
 * characters, never a person: the same check the server makes, said here first). The change is shown in words
 * from two proposals the server made, one without the changes and one with them, and is kept with who made it
 * and why. The contract asks no second person for it, so none is asked here. Nothing is computed in the app:
 * counts, minutes and versions are the server's.
 */

const DAY = /^\d{4}-\d{2}-\d{2}$/;

type Editing = { kind: PendingChange["kind"]; moduleKey: string };

export function PlanPack({
  academyId,
  branchId,
  kind,
  day,
  changes,
  onChanges,
  refusal,
}: {
  academyId: string;
  branchId: string;
  kind: VisitKind;
  /** The chosen day of the visit ("" until it is chosen). */
  day: string;
  changes: readonly PendingChange[];
  onChanges: (next: PendingChange[]) => void;
  /** A refusal of the pack's changes that came back when the visit was planned (`module_unknown`, `reason_invalid` ...). */
  refusal: string | null;
}) {
  const { t, td, text } = useI18n();
  const { n, date } = useFmt();
  const headingId = useId();

  const baseQuery = useMemo<VisitPackProposalQuery>(
    () => ({ academyId, branchId, kind, ...(DAY.test(day) ? { date: day } : {}) }),
    [academyId, branchId, kind, day],
  );
  const base = useVisitPackProposal(baseQuery);
  const preview = useVisitPackProposal(
    changes.length ? { ...baseQuery, ...previewKeys(changes) } : null,
  );
  const shown = changes.length ? preview : base;

  const [editing, setEditing] = useState<Editing | null>(null);

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-3 rounded-control bg-surface-secondary p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold" id={headingId}>
          {t("oversight.plan.pack.title")}
        </h3>
        {shown.data ? (
          <StatusChip
            icon={ListCheck}
            label={t("oversight.plan.pack.version", { version: n(shown.data.packVersion.version) })}
            tone="default"
          />
        ) : null}
      </div>

      <QueryState query={shown} rows={4}>
        {(proposal) => {
          const addable = addableAfter(proposal.addable, changes);
          const diff = base.data && changes.length ? packDiff(base.data, proposal) : null;
          // A module's words from this proposal, else from the one without the changes, else its key.
          const nameOf = (key: string) =>
            moduleTitleOf(proposal, key, text) ??
            (base.data ? moduleTitleOf(base.data, key, text) : undefined) ??
            key;
          const itemsOf = (key: string) =>
            (
              proposal.modules.find((x) => x.key === key) ??
              base.data?.modules.find((x) => x.key === key)
            )?.items ?? 0;
          return (
            <div className="space-y-3">
              <div className="space-y-1 text-sm">
                <p>
                  {t("oversight.plan.pack.versionLine", {
                    version: n(proposal.packVersion.version),
                    date: date(proposal.packVersion.publishedOn),
                  })}
                </p>
                <p className="text-xs text-muted">
                  {DAY.test(day)
                    ? t("oversight.plan.pack.versionRule")
                    : t("oversight.plan.pack.versionNoDay")}
                </p>
                {proposal.packVersion.newer ? (
                  <p className="text-xs text-muted">
                    {t("oversight.plan.pack.newer", {
                      newer: n(proposal.packVersion.newer.version),
                      date: date(proposal.packVersion.newer.publishedOn),
                      taken: n(proposal.packVersion.version),
                    })}
                  </p>
                ) : null}
              </div>

              <Facts>
                <Fact label={t("oversight.plan.pack.items")}>{n(proposal.items.length)}</Fact>
                <Fact label={t("oversight.plan.pack.onFile")}>{n(proposal.onFile)}</Fact>
                <Fact label={t("oversight.plan.pack.onSite")}>{n(proposal.onSite)}</Fact>
                <Fact label={t("oversight.plan.pack.minutes")}>
                  {t("oversight.plan.pack.minutesValue", { minutes: n(proposal.estMinutes) })}
                </Fact>
                {proposal.rechecks > 0 ? (
                  <Fact label={t("oversight.plan.pack.rechecks")}>
                    {t("oversight.plan.pack.recheckValue", { count: proposal.rechecks })}
                  </Fact>
                ) : null}
              </Facts>

              <ModulesTable
                changes={changes}
                modules={proposal.modules}
                nameOf={nameOf}
                onTakeOut={(key) => setEditing({ kind: "remove", moduleKey: key })}
                onUndo={(key) => onChanges(undoChange(changes, key))}
              />

              {changes.length ? (
                <ChangeWords
                  changes={changes}
                  diff={diff}
                  nameOf={nameOf}
                  itemsOf={itemsOf}
                  onUndo={(key) => onChanges(undoChange(changes, key))}
                />
              ) : null}

              {refusal ? (
                <Notice
                  kind="danger"
                  role="alert"
                  title={td(
                    `oversight.plan.pack.error.${refusal}`,
                    t("oversight.plan.pack.error.generic"),
                  )}
                />
              ) : null}

              {editing ? (
                <ReasonForm
                  key={`${editing.kind}:${editing.moduleKey}`}
                  editing={editing}
                  nameOf={nameOf}
                  onCancel={() => setEditing(null)}
                  onKeep={(reason) => {
                    onChanges(applyChange(changes, { ...editing, reason }));
                    setEditing(null);
                  }}
                />
              ) : addable.length ? (
                <Picker
                  isOptional
                  label={t("oversight.plan.pack.addLabel")}
                  options={addable.map((m) => ({
                    id: m.key,
                    label: `${text(m.title)} · ${td(`oversight.plan.pack.source.${m.source}`, m.source)}`,
                  }))}
                  placeholder={t("oversight.plan.pack.addPlaceholder")}
                  value={null}
                  onChange={(key) => {
                    if (key) setEditing({ kind: "add", moduleKey: key });
                  }}
                />
              ) : (
                <p className="text-xs text-muted">{t("oversight.plan.pack.noneToAdd")}</p>
              )}
            </div>
          );
        }}
      </QueryState>
    </section>
  );
}

/** The modules of the pack as a fixed table with a row menu (take out, or undo an addition made here). */
function ModulesTable({
  modules,
  changes,
  nameOf,
  onUndo,
  onTakeOut,
}: {
  modules: readonly ProposedModule[];
  changes: readonly PendingChange[];
  nameOf: (key: string) => string;
  onUndo: (key: string) => void;
  onTakeOut: (key: string) => void;
}) {
  const { t } = useI18n();
  const columns = useModuleColumns({ changes, nameOf, onUndo, onTakeOut });
  return (
    <SummaryTable
      caption={t("oversight.plan.pack.modules")}
      columns={columns}
      getRowId={(m) => m.key}
      minWidth={460}
      rows={modules}
    />
  );
}

/** The modules table's columns: the module, why it is there, its items and its row menu. */
function useModuleColumns({
  changes,
  nameOf,
  onUndo,
  onTakeOut,
}: {
  changes: readonly PendingChange[];
  nameOf: (key: string) => string;
  onUndo: (key: string) => void;
  onTakeOut: (key: string) => void;
}): SummaryColumn<ProposedModule>[] {
  const { t, td } = useI18n();
  const { n } = useFmt();
  const moduleTitle = (m: ProposedModule) => nameOf(m.key);
  return [
    {
      id: "module",
      header: t("oversight.plan.pack.col.module"),
      cell: (m) => (
        <span className="block">
          <span className="font-medium">{moduleTitle(m)}</span>
          <span className="block text-xs text-muted">
            {t("oversight.plan.pack.moduleVersion", { version: n(m.version) })}
          </span>
        </span>
      ),
    },
    {
      id: "why",
      header: t("oversight.plan.pack.col.why"),
      cell: (m) => (
        <span className="block">
          {td(`oversight.visit.moduleWhy.${m.why.key}`, m.why.key)}
          <span className="block text-xs text-muted">
            {td(`oversight.plan.pack.source.${m.source}`, m.source)}
          </span>
        </span>
      ),
    },
    {
      id: "items",
      header: t("oversight.plan.pack.col.items"),
      align: "end",
      cell: (m) => n(m.items),
    },
    {
      id: "actions",
      header: <span className="sr-only">{t("oversight.plan.pack.col.actions")}</span>,
      align: "end",
      cell: (m) => {
        const addedHere = changes.some((c) => c.kind === "add" && c.moduleKey === m.key);
        if (!m.removable && !addedHere)
          return (
            <LockedReason
              label={moduleTitle(m)}
              reason={t("oversight.plan.pack.locked.body", {
                module: moduleTitle(m),
              })}
              title={t("oversight.plan.pack.locked.title")}
            />
          );
        return (
          <MenuButton
            label={t("oversight.plan.pack.actionsFor", { module: moduleTitle(m) })}
            renderTrigger={(open) => (
              <IconButton
                label={t("oversight.plan.pack.actionsFor", {
                  module: moduleTitle(m),
                })}
                onPress={open}
              >
                <Ellipsis aria-hidden className="size-4" />
              </IconButton>
            )}
          >
            {addedHere ? (
              <Dropdown.Item
                id="undo"
                textValue={t("oversight.plan.pack.undo")}
                onAction={() => onUndo(m.key)}
              >
                <Label>{t("oversight.plan.pack.undo")}</Label>
              </Dropdown.Item>
            ) : (
              <Dropdown.Item
                id="remove"
                textValue={t("oversight.plan.pack.remove")}
                variant="danger"
                onAction={() => onTakeOut(m.key)}
              >
                <Label>{t("oversight.plan.pack.remove")}</Label>
              </Dropdown.Item>
            )}
          </MenuButton>
        );
      },
    },
  ];
}

/** The title of a module of a proposal, or of its addable list, as words. */
function moduleTitleOf(
  proposal: Pick<VisitPackProposal, "modules" | "addable">,
  key: string,
  text: (value: ProposedModule["title"]) => string,
): string | undefined {
  const m = proposal.modules.find((x) => x.key === key);
  if (m) return text(m.title);
  const a = proposal.addable.find((x) => x.key === key);
  return a ? text(a.title) : undefined;
}

/** What the supervisor changed, in words, with each reason and the total effect on the pack. */
function ChangeWords({
  changes,
  diff,
  nameOf,
  itemsOf,
  onUndo,
}: {
  changes: readonly PendingChange[];
  diff: ReturnType<typeof packDiff> | null;
  nameOf: (key: string) => string;
  itemsOf: (key: string) => number;
  onUndo: (key: string) => void;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const headingId = useId();
  return (
    <div className="space-y-2 rounded-control border border-separator p-3">
      <h4 className="text-sm font-semibold" id={headingId}>
        {t("oversight.plan.pack.changes")}
      </h4>
      <ul aria-labelledby={headingId} className="space-y-2">
        {changes.map((c) => (
          <li
            key={c.moduleKey}
            className="flex flex-wrap items-start justify-between gap-2 text-sm"
          >
            <span className="min-w-0 flex-1">
              {t(
                c.kind === "add"
                  ? "oversight.plan.pack.changeAdd"
                  : "oversight.plan.pack.changeRemove",
                {
                  module: nameOf(c.moduleKey),
                  items: itemsOf(c.moduleKey),
                },
              )}
              <span className="block text-xs text-muted">
                {t("oversight.plan.pack.changeReason", { reason: c.reason })}
              </span>
            </span>
            <Button
              aria-label={t("oversight.plan.pack.undoFor", { module: nameOf(c.moduleKey) })}
              size="sm"
              variant="ghost"
              onPress={() => onUndo(c.moduleKey)}
            >
              {t("oversight.plan.pack.undo")}
            </Button>
          </li>
        ))}
      </ul>
      {diff ? (
        <p className="text-sm">
          {t("oversight.plan.pack.effect", {
            from: n(diff.items.from),
            to: n(diff.items.to),
            onSite: n(diff.onSite.to),
            minutes: n(diff.minutes.to),
          })}
        </p>
      ) : null}
      <p className="text-xs text-muted">{t("oversight.plan.pack.recorded")}</p>
    </div>
  );
}

/** The reason of one change: required, counted, and never a person (the sheet's own form, not a second dialog). */
function ReasonForm({
  editing,
  nameOf,
  onCancel,
  onKeep,
}: {
  editing: Editing;
  nameOf: (key: string) => string;
  onCancel: () => void;
  onKeep: (reason: string) => void;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<ReturnType<typeof reasonProblemOf>>(null);
  const module = nameOf(editing.moduleKey);
  const keep = () => {
    const found = reasonProblemOf(reason, {
      min: MODULE_REASON.min,
      max: MODULE_REASON.max,
      holdsAPerson,
    });
    setProblem(found);
    if (!found) onKeep(reason.trim());
  };
  return (
    <div
      className="space-y-3 rounded-control border border-separator p-3"
      role="group"
      aria-label={t(
        editing.kind === "add"
          ? "oversight.plan.pack.reason.titleAdd"
          : "oversight.plan.pack.reason.titleRemove",
        { module },
      )}
    >
      <p className="text-sm font-semibold">
        {t(
          editing.kind === "add"
            ? "oversight.plan.pack.reason.titleAdd"
            : "oversight.plan.pack.reason.titleRemove",
          { module },
        )}
      </p>
      <CountedText
        counter={t("oversight.plan.pack.reason.counter", {
          count: n(reason.length),
          max: n(MODULE_REASON.max),
        })}
        description={t("oversight.plan.pack.reason.hint", { min: n(MODULE_REASON.min) })}
        errorMessage={problem ? t(`oversight.plan.pack.reason.error.${problem}`) : undefined}
        label={t("oversight.plan.pack.reason.label")}
        max={MODULE_REASON.max}
        rows={3}
        value={reason}
        onChange={(v) => {
          setReason(v);
          if (problem) setProblem(null);
        }}
      />
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="ghost" onPress={onCancel}>
          {t("oversight.plan.pack.reason.cancel")}
        </Button>
        <Button size="sm" variant="secondary" onPress={keep}>
          {t(
            editing.kind === "add"
              ? "oversight.plan.pack.reason.keepAdd"
              : "oversight.plan.pack.reason.keepRemove",
          )}
        </Button>
      </div>
    </div>
  );
}

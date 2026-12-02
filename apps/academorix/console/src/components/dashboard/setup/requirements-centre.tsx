/**
 * @file requirements-centre.tsx
 * @description The Requirements centre on Settings, Requirements (ACA-2585, the approved board's A1
 * "by type" checklist). It reads `GET /tenancy/requirements` through `useGoLiveRequirements` and
 * shows: the summary (your tasks, what is left to go live), the "Show" segment (`?show=`), then one
 * card per type — academy acceptances, named people, verification and providers — each row with an
 * icon, its name, "Required to go live" when it gates, a status word with its icon, and at most one
 * action. Exactly one action on the page is the accent (the first one required to go live).
 *
 * Every agreement is its own row and its own acceptance (the terms and the DPA separately), offered
 * only when the server's `canAccept` says this person may accept. A deep link names a row by its key
 * (`#terms`, `#safeguarding_lead`): the row is scrolled to and focused, and an agreement that is to
 * do opens its acceptance dialog. The safeguarding lead row (ACA-2881) opens its own drawer
 * (`?item=safeguarding-lead`, board section C) to ask a staff member, offered only on the server's
 * `canNominate` (`GET /iam/safeguarding-lead`); ACA-2886: a finished row names the lead and deputy
 * and offers Change (the same drawer); while a request waits, the row says who was asked
 * and until when, and the drawer shows it with Cancel. ACA-3101: with branch leads only the row is
 * a to-do (not required to go live) linking to the DSL rota.
 */
import type { GoLiveRequirements } from "@academorix/api";
import { useGoLiveRequirements, useSafeguardingLead } from "@academorix/api/react";
import { pendingReviewLine } from "@academorix/i18n";
import { useMarkFallback } from "@academorix/i18n/react";
import type { RequirementKey } from "@academorix/domain";
import {
  ArrowRight,
  ArrowsRotateRight,
  CircleCheck,
  CircleDashed,
  CircleExclamation,
  CircleXmark,
  Clock,
  FileCheck,
  Hourglass,
  Person,
  PlugConnection,
  ShieldCheck,
} from "@gravity-ui/icons";
import { Button, ProgressBar } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";

import { StatusChip, type StatusTone } from "@/components/platform/status";
import { useI18n, useTn } from "@/components/i18n/i18n";
import { scrollBehavior } from "@/functions/reduced-motion.function";

import { formatDate, formatDateIn } from "../format";
import { useUrlView, ViewSegment } from "../layout";
import { SettingsCard } from "../settings/kit";
import { ErrorNote, FormSkeleton } from "../ui";
import { AcceptAgreementDialog, useRequirementName } from "./accept-agreement-dialog";
import {
  CENTRE_FILTERS,
  CENTRE_GROUPS,
  centreRows,
  deepLinkTarget,
  DOCUMENTS_ANCHOR,
  groupCount,
  leadDrawerHref,
  primaryKey,
  rowId,
  summaryOf,
  visibleRows,
  type CentreFilter,
  type CentreGroup,
  type CentreRow,
  type LeadFacts,
  type RowState,
} from "./requirements-centre-model";

const STATE_STYLE: Record<RowState, { tone: StatusTone; icon: typeof CircleCheck }> = {
  done: { tone: "success", icon: CircleCheck },
  todo: { tone: "warning", icon: CircleDashed },
  redo: { tone: "warning", icon: ArrowsRotateRight },
  changes: { tone: "warning", icon: CircleExclamation },
  rejected: { tone: "danger", icon: CircleXmark },
  review: { tone: "default", icon: Hourglass },
  unavailable: { tone: "default", icon: Clock },
};

const GROUP_ICON: Record<CentreGroup, typeof CircleCheck> = {
  acceptance: FileCheck,
  people: Person,
  verification: PlugConnection,
};

/** The centre: loading, an error with Retry, or the checklist. */
export function RequirementsCentre() {
  const { t } = useI18n();
  const q = useGoLiveRequirements();
  if (q.isPending) return <FormSkeleton label={t("console.setup.loading")} rows={6} />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  return <CentreBody page={q.data} onReload={() => void q.refetch()} />;
}

function CentreBody({ page, onReload }: { page: GoLiveRequirements; onReload: () => void }) {
  const { t } = useI18n();
  const mark = useMarkFallback();
  const nameOf = useRequirementName();
  // Who may ask for a safeguarding lead, and the open request: the server's answer. A reader who
  // may not see it (or while it loads) gets no action on that row, never a guess.
  const leadQ = useSafeguardingLead();
  const lead = useMemo<LeadFacts | null>(
    () =>
      leadQ.data
        ? {
            canNominate: leadQ.data.canNominate,
            // ACA-2886: the lead's request and the deputy's may wait side by side.
            open: [leadQ.data.open, leadQ.data.openDeputy].flatMap((r) =>
              r
                ? [{ nomineeName: r.nomineeName, expiresAt: r.expiresAt, position: r.position }]
                : [],
            ),
            current: {
              lead: leadQ.data.current.lead?.name ?? null,
              deputy: leadQ.data.current.deputy?.name ?? null,
            },
          }
        : null,
    [leadQ.data],
  );
  const rows = useMemo(() => centreRows(page, lead), [page, lead]);
  const summary = summaryOf(rows);
  const primary = primaryKey(rows);
  const [openKey, setOpenKey] = useState<RequirementKey | null>(null);
  const [filter, setFilter] = useUrlView<CentreFilter>("show", CENTRE_FILTERS, "all");
  const shown = visibleRows(rows, filter);
  // The dialog follows the server's answer: once the row no longer offers Accept, it closes.
  const openRow = rows.find((r) => r.key === openKey && r.action?.kind === "accept") ?? null;

  const linked = useDeepLink(rows, setOpenKey);

  const segmentOptions = CENTRE_FILTERS.map((id) => ({
    id,
    label: t.dynamic(`console.setup.requirements.centre.show.${id}`, id),
  }));

  return (
    <>
      <SettingsCard title={t("console.setup.requirements.centre.summaryTitle")}>
        <div className="grid gap-3">
          <ProgressBar
            aria-label={t("console.setup.requirements.centre.progress", {
              done: summary.done,
              total: summary.total,
            })}
            maxValue={Math.max(summary.total, 1)}
            minValue={0}
            size="sm"
            value={summary.done}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="type-small font-semibold">
                {t("console.setup.requirements.centre.progress", {
                  done: summary.done,
                  total: summary.total,
                })}
              </span>
              <span className="type-caption text-muted">
                {t("console.setup.requirements.centre.counts", {
                  needs: summary.needs,
                  waiting: summary.waiting,
                })}
              </span>
            </div>
            <ProgressBar.Track>
              <ProgressBar.Fill />
            </ProgressBar.Track>
          </ProgressBar>
          <p className="type-small flex items-start gap-2" role="status">
            <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
            <span>
              {summary.goLiveLeft.length === 0
                ? t("console.setup.requirements.centre.goLiveDone")
                : t("console.setup.requirements.centre.goLiveLeft", {
                    count: summary.goLiveLeft.length,
                    items: summary.goLiveLeft.map((k) => nameOf(k)).join(", "),
                  })}
            </span>
          </p>
        </div>
      </SettingsCard>

      <div className="flex flex-wrap items-center gap-3">
        <span className="type-small text-muted">
          {t("console.setup.requirements.centre.showLabel")}
        </span>
        <ViewSegment
          ariaLabel={t("console.setup.requirements.centre.showLabel")}
          options={segmentOptions}
          value={filter}
          onChange={setFilter}
        />
      </div>

      {shown.length === 0 ? (
        <SettingsCard title={t("console.setup.requirements.centre.emptyTitle")}>
          <p className="type-small text-muted">{t("console.setup.requirements.centre.empty")}</p>
        </SettingsCard>
      ) : (
        CENTRE_GROUPS.map((g) => {
          const its = shown.filter((r) => r.group === g);
          if (its.length === 0) return null;
          const c = groupCount(rows, g);
          const GroupIcon = GROUP_ICON[g];
          // ACA-2987: the acceptance group (agreements accepted for the academy) shows the approved
          // English until its translation is signed off, and says so. Only that group is legal
          // text: another group's English in a partial catalogue is an ordinary gap.
          const pending =
            g === "acceptance"
              ? pendingReviewLine(t, [
                  "console.setup.requirements.centre.group.acceptance",
                  "console.setup.requirements.centre.groupWho.acceptance",
                ])
              : null;
          return (
            <section key={g} aria-labelledby={`requirements-group-${g}`}>
              <SettingsCard
                flush
                helper={t("console.setup.requirements.centre.groupCount", {
                  done: c.done,
                  total: c.total,
                })}
                title={mark(
                  `console.setup.requirements.centre.group.${g}`,
                  t.dynamic(`console.setup.requirements.centre.group.${g}`, g),
                )}
              >
                <p
                  className="type-caption flex items-center gap-2 border-b border-separator px-4 py-2 text-muted"
                  id={`requirements-group-${g}`}
                >
                  <GroupIcon aria-hidden className="size-3.5 shrink-0" />
                  {mark(
                    `console.setup.requirements.centre.groupWho.${g}`,
                    t.dynamic(`console.setup.requirements.centre.groupWho.${g}`, ""),
                  )}
                </p>
                {pending ? (
                  <p className="type-caption border-b border-separator px-4 py-2 text-muted">
                    {pending}
                  </p>
                ) : null}
                <ul className="divide-y divide-separator">
                  {its.map((r) => (
                    <CentreRowView
                      key={r.key}
                      isLinked={r.key === linked}
                      isPrimary={r.key === primary}
                      row={r}
                      onAccept={() => setOpenKey(r.key)}
                    />
                  ))}
                </ul>
              </SettingsCard>
            </section>
          );
        })
      )}

      <AcceptAgreementDialog
        agreement={openRow?.agreement ?? null}
        onClose={() => setOpenKey(null)}
        onStale={onReload}
      />
    </>
  );
}

/** One row: icon, name, tags, the line under it, the status word and at most one action. */
function CentreRowView({
  row,
  isPrimary,
  isLinked,
  onAccept,
}: {
  row: CentreRow;
  isPrimary: boolean;
  /** The row a deep link named: marked with the focus ring until another is chosen. */
  isLinked: boolean;
  onAccept: () => void;
}) {
  const { t } = useI18n();
  const tn = useTn();
  const mark = useMarkFallback();
  const navigate = useNavigate();
  const nameOf = useRequirementName();
  const style = STATE_STYLE[row.state];
  const name = nameOf(row.key);
  const line = rowLine(row, t, tn);
  // ACA-3101: an academy-wide lead to-do unlocks nothing new (going live already is), so no line.
  const unlocks =
    row.state !== "done" && !row.academyWideTodo
      ? t.dynamic(`console.setup.requirements.centre.unlocks.${row.key}`, "")
      : "";
  // ACA-3101: the academy-wide lead to-do links to the DSL rota, named as that card is. The to-do's
  // own sentence waits for ACA-3070's module locale namespace (CTO ruling 2 Dec: no flat keys).
  const rotaLabel = row.academyWideTodo ? t("console.care.safety.settings.rotaTitle") : null;
  const variant = isPrimary ? "primary" : "secondary";

  return (
    <li
      className={clsx(
        "flex scroll-mt-24 flex-wrap items-start gap-3 px-4 py-3 outline-none",
        "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus",
        isLinked && "ring-2 ring-inset ring-focus",
      )}
      data-academy-wide-todo={row.academyWideTodo ? "" : undefined}
      data-linked={isLinked ? "" : undefined}
      data-requirement={row.key}
      data-state={row.state}
      id={rowId(row.key)}
      tabIndex={-1}
    >
      <style.icon aria-hidden className="mt-0.5 size-[18px] shrink-0 text-muted" />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="type-small font-semibold">
            {mark(`console.setup.requirements.centre.key.${row.key}`, name)}
          </span>
          {row.gates && row.state !== "done" ? (
            <span className="type-caption rounded-full border border-separator px-2 py-0.5 text-muted">
              {t("console.setup.requirements.centre.requiredToGoLive")}
            </span>
          ) : null}
        </div>
        {line ? <p className="type-caption text-muted">{line}</p> : null}
        {row.leadHolders?.lead ? (
          <p className="type-caption" data-testid={`holders-${row.key}`}>
            {row.leadHolders.deputy
              ? t("console.setup.requirements.lead.rowNamedWithDeputy", {
                  name: row.leadHolders.lead,
                  deputy: row.leadHolders.deputy,
                })
              : t("console.setup.requirements.lead.rowNamed", { name: row.leadHolders.lead })}
          </p>
        ) : row.leadHolders?.deputy ? (
          <p className="type-caption" data-testid={`holders-${row.key}`}>
            {t("console.setup.requirements.lead.rowDeputy", { deputy: row.leadHolders.deputy })}
          </p>
        ) : null}
        {row.leadRequests.map((r) => (
          <p
            key={r.position}
            className="type-caption flex items-start gap-1.5"
            data-testid={`waiting-${row.key}-${r.position}`}
          >
            <Hourglass aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted" />
            <span>
              {t(
                r.position === "deputy"
                  ? "console.setup.requirements.lead.rowWaitingDeputy"
                  : "console.setup.requirements.lead.rowWaiting",
                { name: r.nomineeName, date: formatDate(r.expiresAt) },
              )}
            </span>
          </p>
        ))}
        {row.item?.reason ? (
          <p className="type-small" dir="auto">
            {t("console.setup.requirements.centre.reviewerNote", { note: row.item.reason })}
          </p>
        ) : null}
        {unlocks ? (
          <p className="type-caption">
            <span className="font-semibold">
              {t("console.setup.requirements.centre.unlocksLabel")}
            </span>{" "}
            {mark(`console.setup.requirements.centre.unlocks.${row.key}`, unlocks)}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <StatusChip
          icon={style.icon}
          label={t.dynamic(`console.setup.requirements.centre.state.${row.state}`, row.state)}
          tone={style.tone}
        />
        {row.action?.kind === "accept" ? (
          <Button
            aria-label={t(
              row.action.renewal
                ? "console.setup.requirements.centre.reviewChangesOf"
                : "console.setup.requirements.centre.reviewAcceptOf",
              { agreement: name },
            )}
            data-testid={`accept-${row.key}`}
            size="sm"
            variant={variant}
            onPress={onAccept}
          >
            {tn(
              row.action.renewal
                ? "console.setup.requirements.centre.reviewChanges"
                : "console.setup.requirements.centre.reviewAccept",
            )}
          </Button>
        ) : row.action?.kind === "documents" ? (
          <Button
            aria-label={t("console.setup.requirements.centre.documentsOf", { item: name })}
            size="sm"
            variant={variant}
            onPress={() => focusDocuments()}
          >
            {t("console.setup.requirements.centre.documents")}
          </Button>
        ) : row.action?.kind === "name" ? (
          <Button
            aria-label={t(
              row.action.pending
                ? "console.setup.requirements.lead.seeRequestOf"
                : row.action.change
                  ? "console.setup.requirements.lead.changeOf"
                  : "console.setup.requirements.lead.nameOf",
              { item: name },
            )}
            data-testid={`name-${row.key}`}
            size="sm"
            variant={variant}
            onPress={() => void navigate(leadDrawerHref())}
          >
            {t(
              row.action.pending
                ? "console.setup.requirements.lead.seeRequest"
                : row.action.change
                  ? "console.setup.requirements.lead.change"
                  : "console.setup.requirements.lead.name",
            )}
          </Button>
        ) : row.action?.kind === "link" ? (
          <Button
            aria-label={
              rotaLabel ?? t.dynamic(`console.setup.requirements.centre.linkOf.${row.key}`, name)
            }
            data-testid={`link-${row.key}`}
            size="sm"
            variant={variant}
            onPress={() => {
              if (row.action?.kind === "link") void navigate(row.action.to);
            }}
          >
            {rotaLabel ?? t.dynamic(`console.setup.requirements.centre.link.${row.key}`, name)}
            <ArrowRight aria-hidden className="size-3.5 rtl:rotate-180" />
          </Button>
        ) : null}
      </div>
    </li>
  );
}

type Translate = ReturnType<typeof useI18n>["t"];

/**
 * The line under a row's name: who accepted which version and when, or the facts behind an item.
 * The acceptance line is a legal text: it draws through `tn`, marked when shown in English (ACA-3020).
 */
function rowLine(row: CentreRow, t: Translate, tn: ReturnType<typeof useTn>): ReactNode {
  const a = row.agreement;
  if (a) {
    if (a.acceptance)
      return tn("console.setup.requirements.centre.acceptedBy", {
        name: a.acceptance.signerName,
        version: a.acceptance.version,
        // In the approved English, an English date: one in Urdu would reorder the line (ACA-3020).
        date: formatDateIn(
          a.acceptance.acceptedAt,
          t.langOf("console.setup.requirements.centre.acceptedBy"),
        ),
      });
    if (!a.available) return t("console.setup.requirements.centre.unavailable");
    if (a.renewal)
      return t("console.setup.requirements.centre.renewal", {
        previous: a.renewal.previousVersion,
        date: formatDate(a.renewal.previousAcceptedAt),
        version: a.version ?? "",
      });
    return a.version ? t("console.setup.requirements.centre.version", { version: a.version }) : "";
  }
  const d = row.item?.detail;
  if (d?.kind === "safeguarding_lead" && d.leadCount !== null)
    return t("console.setup.requirements.centre.leadCount", { count: d.leadCount });
  if (d?.kind === "background_checks")
    return t("console.setup.requirements.centre.checksCount", { valid: d.valid, total: d.total });
  if (d?.kind === "payout")
    return t.dynamic(`console.setup.requirements.centre.payout.${d.state}`, d.state);
  if (row.item?.submittedAt && row.state === "review")
    return t("console.setup.requirements.centre.sentOn", {
      date: formatDate(row.item.submittedAt),
    });
  return "";
}

/**
 * Moves focus to the "Documents asked for" card on the same page. The scroll is smooth unless the
 * person asked for reduced motion (row 3.17 / ACA-312), then it jumps.
 */
function focusDocuments() {
  const el = document.getElementById(DOCUMENTS_ANCHOR);
  if (!el) return;
  el.scrollIntoView({ block: "start", behavior: scrollBehavior() });
  el.focus({ preventScroll: true });
}

/**
 * A deep link (`/settings/requirements#terms`) opens its item once the page has loaded: the row is
 * scrolled to and focused, and an agreement this person may accept opens its dialog. It runs again
 * when the hash changes, never on a reload of the same data.
 */
function useDeepLink(
  rows: readonly CentreRow[],
  open: (k: RequirementKey) => void,
): RequirementKey | null {
  const { hash } = useLocation();
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!hash || handled.current === hash) return;
    const target = deepLinkTarget(hash, rows);
    if (!target) return;
    handled.current = hash;
    const el = document.getElementById(rowId(target.key));
    if (el) {
      el.scrollIntoView({ block: "center" });
      el.focus({ preventScroll: true });
    }
    if (target.openAccept) open(target.key);
  }, [hash, rows, open]);
  // The row the address names, marked while the address names it.
  return deepLinkTarget(hash, rows)?.key ?? null;
}

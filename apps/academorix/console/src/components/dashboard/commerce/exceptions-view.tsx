import { PageState } from "@/components/platform/page-states";
import type { EntitlementException, StaffExtra } from "@academorix/api";
import {
  useCommerceSettings,
  useDecideExtras,
  useEntitlementExceptions,
  useResolveEntitlementExceptions,
  useStaffExtras,
} from "@academorix/api/react";
import type {
  EntitlementExceptionKind,
  EntitlementExceptionResolution,
  ExtraDecision,
} from "@academorix/domain";
import { formatMoney, money } from "@academorix/domain";
import { Button, Checkbox } from "@heroui/react";
import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";

import { notify } from "@/components/platform";
import { EmptyState } from "@/components/platform/empty-state";
import { EXCEPTION_LIST_CAP, ListCutNote, listCut } from "@/components/platform/list-cut";
import { SummaryTable } from "@/components/platform/summary-table";
import { useT } from "@/components/i18n/i18n";

import type { FormValues } from "../crud";
import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { PageShell } from "../layout";
import { ReasonDialog } from "../reason-dialog";
import { SettingsFields } from "../settings/kit";
import { Panel } from "../ui";
import { AdjustForm } from "./entitlements-view";
import { NoAccess, PermButton, useCommerceToasts } from "./kit";
import {
  affectedPeople,
  exceptionFacts,
  namesLine,
  PANEL_KINDS,
  PANEL_RESOLUTIONS,
  liveSelection,
  resolutionCostFor,
  sumAmounts,
  sumUnits,
  type ExceptionKindId,
} from "./session-money-model";

/*
 * Spec 058 E.28 / E.31 — Finance › Exceptions: everything about session units that waits for a
 * person, in one queue (entitlements.view to read).
 *
 *   Extra sessions   pending the parent's authorization or staff review. Bulk "Approve →
 *                    invoice" and "Waive" (a reason, audited), "Set price" for one with no rate,
 *                    and "Adjust" (the units drawer) for the player. extras.decide on the server;
 *                    every one of these is drawn only on the server's answer (canDecide /
 *                    canResolve), never for a reader who may not act (lead N6, CM-7).
 *   Offline conflicts  two devices disagreed on a mark (or a mark arrived after the register was
 *                    confirmed): the register kept one, the units moved once. Keep it, or mark it
 *                    corrected after fixing the register.
 *   Unresolved       reservations 24 h past their session with no register: release the units
 *                    or forfeit them (a no-show). entitlements.adjust on the server.
 *
 * Extras pending review also appear in the front-desk approvals inbox (a kind there).
 */

const denied = (e: unknown) => (e as { code?: string } | null)?.code === "permission_denied";

type Pending =
  | { what: "extras"; ids: string[]; decision: ExtraDecision }
  | {
      what: "exceptions";
      ids: string[];
      resolution: EntitlementExceptionResolution;
    };

function useSelection() {
  const [sel, setSel] = useState<Set<string>>(new Set());
  return {
    sel,
    toggle: (id: string) =>
      setSel((s) => {
        const n = new Set(s);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
      }),
    clear: () => setSel(new Set()),
    setAll: (ids: readonly string[]) => setSel(new Set(ids)),
  };
}

/** Select every row on the list, or clear the selection when all of them are already selected. */
function SelectAll({
  ids,
  live,
  sel,
}: {
  ids: readonly string[];
  live: readonly string[];
  sel: ReturnType<typeof useSelection>;
}) {
  const t = useT();
  if (!ids.length) return null;
  const all = live.length === ids.length;
  return (
    <Button size="sm" variant="ghost" onPress={() => (all ? sel.clear() : sel.setAll(ids))}>
      {all ? t("console.exceptions.clearSelection") : t("console.exceptions.selectAll")}
    </Button>
  );
}

function Pick({
  id,
  label,
  sel,
}: {
  id: string;
  label: string;
  sel: ReturnType<typeof useSelection>;
}) {
  return (
    <Checkbox
      aria-label={label}
      isSelected={sel.sel.has(id)}
      variant="secondary"
      onChange={() => sel.toggle(id)}
    >
      <Checkbox.Content>
        <Checkbox.Control>
          <Checkbox.Indicator />
        </Checkbox.Control>
      </Checkbox.Content>
    </Checkbox>
  );
}

export function ExceptionsView() {
  const t = useT();
  const [params] = useSearchParams();
  const athleteId = params.get("athleteId") ?? undefined;
  const extras = useStaffExtras({
    status: "pending_authorization,pending_review",
    ...(athleteId ? { athleteId } : {}),
  });
  const exceptions = useEntitlementExceptions({
    status: "open",
    ...(athleteId ? { athleteId } : {}),
  });
  const decide = useDecideExtras();
  const resolve = useResolveEntitlementExceptions();
  const { errorText } = useCommerceToasts();
  const extraSel = useSelection();
  // The server's answers say whether this person may decide an extra / resolve an exception
  // (listExtras.canDecide, listEntitlementExceptions.canResolve: commerce, hr-16-money-server-1).
  // Only an explicit `true` opens the buttons: an answer without the flag keeps them shut.
  const canDecide = serverAllows(extras.data, "canDecide");
  const canResolve = serverAllows(exceptions.data, "canResolve");
  const sels: Record<ExceptionKindId, ReturnType<typeof useSelection>> = {
    payg_held: useSelection(),
    pack_reversed: useSelection(),
    payment_pending: useSelection(),
    unresolved_reservation: useSelection(),
    attendance_conflict: useSelection(),
  };
  const [pending, setPending] = useState<Pending | null>(null);
  const [priceFor, setPriceFor] = useState<StaffExtra | null>(null);
  const [adjustFor, setAdjustFor] = useState<string | null>(null);
  const title = t("console.exceptions.title");

  if ((extras.isError && denied(extras.error)) || (exceptions.isError && denied(exceptions.error)))
    return (
      <PageShell title={title} variant="list">
        <NoAccess what={t("console.exceptions.noAccessWhat")} />
      </PageShell>
    );

  const extraRows = extras.data?.extras ?? [];
  const exRows = exceptions.data?.exceptions ?? [];
  const exCut = listCut(exRows.length, EXCEPTION_LIST_CAP);
  const byKind = (k: EntitlementExceptionKind) => exRows.filter((e) => e.kind === k);
  // Selections only count rows still on the list (a refetch or another person can remove some).
  const extraIds = liveSelection(extraSel.sel, extraRows);

  const approve = async (ids: string[]) => {
    try {
      const r = await decide.mutateAsync({ ids, decision: "approve" });
      notify.success(t("console.exceptions.approved", { count: r.results.length }));
      extraSel.clear();
    } catch (e) {
      notify.danger(t("console.exceptions.failed"), { description: errorText(e) });
    }
  };

  return (
    <PageShell
      actions={
        <Link
          className="type-small font-medium underline-offset-2 hover:underline"
          to="/finance/entitlements"
        >
          {t("console.exceptions.toEntitlements")}
        </Link>
      }
      description={t("console.exceptions.description")}
      title={title}
      variant="list"
    >
      <div className="space-y-6">
        <Panel
          action={
            extraRows.length ? (
              <div className="flex flex-wrap gap-2">
                <SelectAll ids={extraRows.map((x) => x.id)} live={extraIds} sel={extraSel} />
                {extraIds.length ? (
                  <>
                    <PermButton
                      allowed={canDecide}
                      isPending={decide.isPending}
                      size="sm"
                      variant="primary"
                      onPress={() => void approve(extraIds)}
                    >
                      {t("console.exceptions.approveInvoice", { count: extraIds.length })}
                    </PermButton>
                    <PermButton
                      allowed={canDecide}
                      size="sm"
                      variant="secondary"
                      onPress={() =>
                        setPending({ what: "extras", ids: extraIds, decision: "waive" })
                      }
                    >
                      {t("console.exceptions.waive")}
                    </PermButton>
                  </>
                ) : null}
              </div>
            ) : null
          }
          description={t("console.exceptions.extrasHint")}
          title={t("console.exceptions.extras", { count: extras.data?.open ?? 0 })}
        >
          <PageState
            error={extras.error}
            isPending={!extras.data}
            onRetry={() => void extras.refetch()}
            rows={3}
          >
            {!extraRows.length ? (
              <EmptyState
                title={t("console.exceptions.noExtras")}
                why={t("console.exceptions.noExtrasWhy")}
              />
            ) : (
              <SummaryTable
                caption={t("console.exceptions.extras", { count: extraRows.length })}
                columns={[
                  {
                    id: "pick",
                    header: "",
                    cell: (x) => (
                      <Pick
                        id={x.id}
                        label={t("console.exceptions.select", { name: x.athleteName })}
                        sel={extraSel}
                      />
                    ),
                  },
                  {
                    id: "who",
                    header: t("console.entitlements.col.player"),
                    cell: (x) => x.athleteName,
                  },
                  {
                    id: "date",
                    header: t("console.entitlements.col.date"),
                    cell: (x) => x.attendedOn,
                  },
                  {
                    id: "status",
                    header: t("console.entitlements.col.status"),
                    cell: (x) =>
                      `${t.dynamic(`console.exceptions.status.${x.status}`, x.status)}${x.flag ? ` · ${t.dynamic(`console.exceptions.flag.${x.flag}`, x.flag)}` : ""}`,
                  },
                  {
                    id: "payer",
                    header: t("console.exceptions.payer"),
                    cell: (x) => x.payerName ?? "—",
                  },
                  {
                    id: "amount",
                    header: t("console.entitlements.col.amount"),
                    align: "end",
                    cell: (x) =>
                      x.amount ? formatMoney(x.amount) : t("console.exceptions.noPrice"),
                  },
                  {
                    id: "actions",
                    header: t("console.pricing.col.actions"),
                    align: "end",
                    cell: (x) => (
                      // CM-7 / lead N6: like Invoice and Waive, these two write money or units, so
                      // they are drawn only on the server's answer: "Set price" decides the extra
                      // (`canDecide`, extras.decide), "Adjust" moves units (`canResolve`, which the
                      // server gives for entitlements.adjust). A person without it sees neither.
                      <div className="flex flex-wrap justify-end gap-2">
                        {x.amount || !canDecide ? null : (
                          <Button size="sm" variant="secondary" onPress={() => setPriceFor(x)}>
                            {t("console.exceptions.setPrice")}
                          </Button>
                        )}
                        {canResolve ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onPress={() => setAdjustFor(x.athleteId)}
                          >
                            {t("console.exceptions.adjust")}
                          </Button>
                        ) : null}
                      </div>
                    ),
                  },
                ]}
                getRowId={(x) => x.id}
                rows={extraRows}
              />
            )}
          </PageState>
        </Panel>
        {PANEL_KINDS.map((kind) => {
          const sel = sels[kind];
          const rows = byKind(kind);
          const choices = PANEL_RESOLUTIONS[kind];
          const ids = liveSelection(sel.sel, rows);
          return (
            <Panel
              key={kind}
              action={
                rows.length ? (
                  <div className="flex flex-wrap items-start justify-end gap-3">
                    <SelectAll ids={rows.map((r) => r.id)} live={ids} sel={sel} />
                    {(ids.length ? choices : []).map((c) => (
                      <div key={c} className="flex flex-col items-end gap-1">
                        <PermButton
                          allowed={canResolve}
                          size="sm"
                          variant={c === "forfeit" ? "danger-soft" : "secondary"}
                          onPress={() =>
                            setPending({
                              what: "exceptions",
                              ids,
                              resolution: c as EntitlementExceptionResolution,
                            })
                          }
                        >
                          {resolveLabel(t, kind, c, ids.length)}
                        </PermButton>
                        <span className="type-small text-muted">
                          {t(`console.money.r164.cost.${resolutionCostFor(kind, c)}`)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null
              }
              description={t(`console.exceptions.kind.${kind}.hint`)}
              title={t(`console.exceptions.kind.${kind}.title`, { count: rows.length })}
            >
              <PageState
                error={exceptions.error}
                isPending={!exceptions.data}
                onRetry={() => void exceptions.refetch()}
                rows={2}
              >
                {!rows.length ? (
                  <EmptyState
                    title={t("console.exceptions.none")}
                    why={t(`console.exceptions.kind.${kind}.none`)}
                  />
                ) : (
                  <div className="space-y-3">
                    <KindSummary cut={exCut} kind={kind} rows={rows} />
                    <ExceptionTable kind={kind} rows={rows} sel={sel} />
                  </div>
                )}
              </PageState>
            </Panel>
          );
        })}
      </div>
      <ReasonDialog
        body={pending ? pendingBody(t, pending, exRows) : null}
        confirmLabel={t("console.exceptions.confirm")}
        isOpen={pending !== null}
        title={t("console.exceptions.reasonTitle")}
        tone={
          pending && pending.what === "exceptions" && pending.resolution === "forfeit"
            ? "danger"
            : "default"
        }
        onConfirm={async (reason) => {
          if (!pending) return;
          if (pending.what === "extras") {
            const r = await decide.mutateAsync({
              ids: pending.ids,
              decision: pending.decision,
              reason,
            });
            notify.success(t("console.exceptions.decided", { count: r.results.length }));
            extraSel.clear();
          } else {
            const r = await resolve.mutateAsync({
              ids: pending.ids,
              resolution: pending.resolution,
              reason,
            });
            notify.success(t("console.exceptions.resolved", { count: r.results.length }));
            for (const k of PANEL_KINDS) sels[k].clear();
          }
        }}
        onOpenChange={(o) => !o && setPending(null)}
      />
      <OverlaySheet
        ariaLabel={t("console.exceptions.setPrice")}
        isOpen={priceFor !== null}
        size="md"
        onOpenChange={(o) => !o && setPriceFor(null)}
      >
        {priceFor && canDecide ? <PriceForm extra={priceFor} /> : null}
      </OverlaySheet>
      <OverlaySheet
        ariaLabel={t("console.exceptions.adjust")}
        isOpen={adjustFor !== null}
        size="md"
        onOpenChange={(o) => !o && setAdjustFor(null)}
      >
        {adjustFor && canResolve ? <AdjustForm athleteId={adjustFor} mode="adjust" /> : null}
      </OverlaySheet>
    </PageShell>
  );
}

const KEEP_LIKE: readonly string[] = ["pack_reversed", "payment_pending"];

/** The button's words: "keep the register" only fits a conflict, the other kinds keep a result. */
function resolveLabel(t: ReturnType<typeof useT>, kind: ExceptionKindId, c: string, count: number) {
  return c === "keep" && KEEP_LIKE.includes(kind)
    ? t("console.money.r164.resolve.keep", { count })
    : t.dynamic(`console.exceptions.resolve.${c}`, c, { count });
}

/**
 * The dialog says what the answer does and names who it reaches; an answer that moves money also
 * names the amount (ui.md: cost by consequence).
 */
function pendingBody(
  t: ReturnType<typeof useT>,
  p: Pending,
  all: readonly EntitlementException[],
): ReactNode {
  if (p.what === "extras") return t("console.exceptions.waiveBody", { count: p.ids.length });
  const rows = all.filter((e) => p.ids.includes(e.id));
  const keepResult =
    p.resolution === "keep" && rows.length > 0 && rows.every((r) => KEEP_LIKE.includes(r.kind));
  const base = keepResult
    ? t("console.money.r164.resolve.keepBody", { count: p.ids.length })
    : t(`console.exceptions.resolveBody.${p.resolution}`, { count: p.ids.length });
  const kinds = new Set(rows.map((r) => r.kind));
  const cost = resolutionCostFor(kinds.size === 1 ? [...kinds][0]! : "", p.resolution);
  const names = namesLine(affectedPeople(rows));
  const held = p.resolution === "waive" ? sumAmounts(rows) : [];
  const who = names.shown.join(", ") + (names.more ? ` +${names.more}` : "");
  // No amount here (lead verdict Y7): a sum made in the browser is before VAT, and the invoice the
  // family gets is the server's figure with VAT, known only once it is made.
  return (
    <div className="space-y-1">
      <p>{base}</p>
      {cost !== "reversible" && who ? (
        <p>{t("console.money.r164.dialog.reaches", { names: who })}</p>
      ) : null}
      {p.resolution === "waive" && held.length ? (
        <p className="type-data">
          {t("console.money.fu.waive.writesOff", {
            amount: held.map((x) => formatMoney(money(x.amountMinor, x.currency))).join(" · "),
          })}
        </p>
      ) : null}
    </div>
  );
}

/** Who is affected and what the panel holds, before the table. */
function KindSummary({
  kind,
  rows,
  cut,
}: {
  kind: ExceptionKindId;
  rows: readonly EntitlementException[];
  /** The open list reached the server's page size: these sums cover that page only (N1). */
  cut: number | null;
}) {
  const t = useT();
  const names = namesLine(affectedPeople(rows));
  const totals = sumAmounts(rows);
  const credits = sumUnits(rows);
  return (
    <div className="type-small space-y-1 text-muted">
      <p>
        {names.more
          ? t("console.money.r164.panel.affectsMore", {
              names: names.shown.join(", "),
              count: names.more,
            })
          : t("console.money.r164.panel.affects", { names: names.shown.join(", ") })}
      </p>
      {kind === "payg_held" && totals.length ? (
        <p className="type-data">
          {t("console.money.n3.panel.holdsAmountBeforeVat", {
            amount: totals.map((x) => formatMoney(money(x.amountMinor, x.currency))).join(" · "),
          })}
        </p>
      ) : null}
      {kind === "pack_reversed" && credits > 0 ? (
        <p className="type-data">{t("console.money.r164.panel.creditsOwed", { count: credits })}</p>
      ) : null}
      <ListCutNote cut={cut} />
    </div>
  );
}

/** One sentence per row: what happened, with the figures the server sent. */
function rowWhat(t: ReturnType<typeof useT>, e: EntitlementException): string {
  const f = exceptionFacts(e);
  if (e.kind === "payg_held")
    return f.amount
      ? t("console.money.r164.row.payg_held", {
          amount: formatMoney(money(f.amount.amountMinor, f.amount.currency)),
        })
      : t("console.money.r164.row.payg_held_noPrice");
  if (e.kind === "pack_reversed")
    return f.units && f.units > 0
      ? t("console.money.r164.row.pack_reversed", {
          credits: t("console.money.r164.panel.creditsOwed", { count: f.units }),
        })
      : t("console.money.r164.row.pack_reversed_all");
  return t.dynamic(`console.money.r164.row.${e.kind}`, e.kind);
}

function ExceptionTable({
  kind,
  rows,
  sel,
}: {
  kind: EntitlementExceptionKind;
  rows: readonly EntitlementException[];
  sel: ReturnType<typeof useSelection>;
}) {
  const t = useT();
  const mark = (m: string | null) => (m ? t.dynamic(`console.exceptions.mark.${m}`, m) : "—");
  return (
    <SummaryTable
      caption={t(`console.exceptions.kind.${kind}.title`, { count: rows.length })}
      columns={[
        {
          id: "pick",
          header: "",
          cell: (x) => (
            <Pick
              id={x.id}
              label={t("console.exceptions.select", { name: x.athleteName })}
              sel={sel}
            />
          ),
        },
        {
          id: "who",
          header: t("console.entitlements.col.player"),
          cell: (x) => (
            <Link
              className="underline-offset-2 hover:underline"
              to={`/finance/entitlements?athleteId=${encodeURIComponent(x.athleteId)}`}
            >
              {x.athleteName}
            </Link>
          ),
        },
        ...(kind === "pack_reversed"
          ? []
          : [
              {
                id: "session",
                header: t("console.entitlements.col.session"),
                cell: (x: EntitlementException) => x.sessionId ?? "—",
              },
            ]),
        ...(kind === "payg_held" || kind === "pack_reversed" || kind === "payment_pending"
          ? [
              {
                id: "what",
                header: t("console.money.r164.col.what"),
                cell: (x: EntitlementException) => rowWhat(t, x),
              },
            ]
          : []),
        ...(kind === "attendance_conflict"
          ? [
              {
                id: "marks",
                header: t("console.exceptions.marks"),
                cell: (x: EntitlementException) =>
                  t("console.exceptions.markLine", {
                    kept: mark(x.keptStatus),
                    incoming: mark(x.incomingStatus),
                  }),
              },
              {
                id: "times",
                header: t("console.exceptions.occurrences"),
                align: "end" as const,
                cell: (x: EntitlementException) => x.occurrences,
              },
            ]
          : []),
        {
          id: "since",
          header: t("console.exceptions.since"),
          cell: (x) => x.firstSeenAt.slice(0, 16).replace("T", " "),
        },
      ]}
      getRowId={(x) => x.id}
      rows={rows}
    />
  );
}

/** Approve one extra the programme has no PAYG rate for: staff enter the price (before VAT). */
function PriceForm({ extra }: { extra: StaffExtra }) {
  const t = useT();
  const layer = useOverlayLayer();
  const decide = useDecideExtras();
  const settings = useCommerceSettings();
  const { errorText } = useCommerceToasts();
  const currency = settings.data?.currency ?? "AED";
  const [values, setValues] = useState<FormValues>({ amountMinor: null });
  const [error, setError] = useState("");
  const save = async () => {
    const amount = typeof values.amountMinor === "number" ? values.amountMinor : null;
    if (amount === null || amount < 0) return setError(t("console.exceptions.priceRequired"));
    try {
      await decide.mutateAsync({ ids: [extra.id], decision: "approve", amountMinor: amount });
      notify.success(t("console.exceptions.approved", { count: 1 }));
      layer.forceClose();
    } catch (e) {
      notify.danger(t("console.exceptions.failed"), { description: errorText(e) });
    }
  };
  return (
    <ResourceDrawer
      primary={{
        label: t("console.exceptions.approveOne"),
        onPress: () => void save(),
        isPending: decide.isPending,
      }}
      subtitle={`${extra.athleteName} · ${extra.attendedOn}`}
      title={t("console.exceptions.setPrice")}
    >
      <OverlayForm
        id="extra-price"
        isDirty={values.amountMinor !== null}
        onSubmit={() => void save()}
      >
        <p className="type-small mb-4 text-muted">{t("console.exceptions.priceHint")}</p>
        <SettingsFields
          errors={{ amountMinor: error }}
          fields={[
            {
              name: "amountMinor",
              label: t("console.entitlements.col.amount"),
              kind: "money",
              currency,
              wide: true,
            },
          ]}
          values={values as never}
          onChange={(n, v) => {
            setValues((x) => ({ ...x, [n]: v }));
            setError("");
          }}
        />
      </OverlayForm>
    </ResourceDrawer>
  );
}

/** Whether the server's answer carries `flag: true` (rule 5: the server decides; absent = no). */
function serverAllows(answer: object | undefined, flag: "canDecide" | "canResolve"): boolean {
  return (
    answer !== undefined && flag in answer && (answer as Record<string, unknown>)[flag] === true
  );
}

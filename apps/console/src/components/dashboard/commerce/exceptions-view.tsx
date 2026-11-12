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
import { formatMoney } from "@academorix/domain";
import { Button, Checkbox } from "@heroui/react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";

import { notify } from "@/components/platform";
import { EmptyState } from "@/components/platform/empty-state";
import { SummaryTable } from "@/components/platform/summary-table";
import { useT } from "@/lib/i18n";

import type { FormValues } from "../crud/types";
import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { PageShell } from "../layout";
import { ReasonDialog } from "../reason-dialog";
import { SettingsFields } from "../settings/kit";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import { AdjustForm } from "./entitlements-view";
import { NoAccess, useCommerceToasts } from "./kit";

/*
 * Spec 058 E.28 / E.31 — Finance › Exceptions: everything about session units that waits for a
 * person, in one queue (entitlements.view to read).
 *
 *   Extra sessions   pending the parent's authorization or staff review. Bulk "Approve →
 *                    invoice" and "Waive" (a reason, audited), "Set price" for one with no rate,
 *                    and "Adjust" (the units drawer) for the player. extras.decide on the server.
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
  };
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
  const conflictSel = useSelection();
  const unresolvedSel = useSelection();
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
  const byKind = (k: EntitlementExceptionKind) => exRows.filter((e) => e.kind === k);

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
            extraSel.sel.size ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  isPending={decide.isPending}
                  size="sm"
                  variant="primary"
                  onPress={() => void approve([...extraSel.sel])}
                >
                  {t("console.exceptions.approveInvoice", { count: extraSel.sel.size })}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() =>
                    setPending({ what: "extras", ids: [...extraSel.sel], decision: "waive" })
                  }
                >
                  {t("console.exceptions.waive")}
                </Button>
              </div>
            ) : null
          }
          description={t("console.exceptions.extrasHint")}
          title={t("console.exceptions.extras", { count: extras.data?.open ?? 0 })}
        >
          {extras.isError ? (
            <ErrorNote error={extras.error} onRetry={() => void extras.refetch()} />
          ) : !extras.data ? (
            <RowsSkeleton rows={3} />
          ) : !extraRows.length ? (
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
                  cell: (x) => (x.amount ? formatMoney(x.amount) : t("console.exceptions.noPrice")),
                },
                {
                  id: "actions",
                  header: t("console.pricing.col.actions"),
                  align: "end",
                  cell: (x) => (
                    <div className="flex flex-wrap justify-end gap-2">
                      {x.amount ? null : (
                        <Button size="sm" variant="secondary" onPress={() => setPriceFor(x)}>
                          {t("console.exceptions.setPrice")}
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onPress={() => setAdjustFor(x.athleteId)}>
                        {t("console.exceptions.adjust")}
                      </Button>
                    </div>
                  ),
                },
              ]}
              getRowId={(x) => x.id}
              rows={extraRows}
            />
          )}
        </Panel>
        {(
          [
            ["attendance_conflict", conflictSel, ["keep", "corrected"]],
            ["unresolved_reservation", unresolvedSel, ["release", "forfeit"]],
          ] as const
        ).map(([kind, sel, choices]) => (
          <Panel
            key={kind}
            action={
              sel.sel.size ? (
                <div className="flex flex-wrap gap-2">
                  {choices.map((c) => (
                    <Button
                      key={c}
                      size="sm"
                      variant={c === "forfeit" ? "danger-soft" : "secondary"}
                      onPress={() =>
                        setPending({ what: "exceptions", ids: [...sel.sel], resolution: c })
                      }
                    >
                      {t(`console.exceptions.resolve.${c}`, { count: sel.sel.size })}
                    </Button>
                  ))}
                </div>
              ) : null
            }
            description={t(`console.exceptions.kind.${kind}.hint`)}
            title={t(`console.exceptions.kind.${kind}.title`, { count: byKind(kind).length })}
          >
            {exceptions.isError ? (
              <ErrorNote error={exceptions.error} onRetry={() => void exceptions.refetch()} />
            ) : !exceptions.data ? (
              <RowsSkeleton rows={2} />
            ) : !byKind(kind).length ? (
              <EmptyState
                title={t("console.exceptions.none")}
                why={t(`console.exceptions.kind.${kind}.none`)}
              />
            ) : (
              <ExceptionTable kind={kind} rows={byKind(kind)} sel={sel} />
            )}
          </Panel>
        ))}
      </div>
      <ReasonDialog
        body={pending ? pendingBody(t, pending) : null}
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
            conflictSel.clear();
            unresolvedSel.clear();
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
        {priceFor ? <PriceForm extra={priceFor} /> : null}
      </OverlaySheet>
      <OverlaySheet
        ariaLabel={t("console.exceptions.adjust")}
        isOpen={adjustFor !== null}
        size="md"
        onOpenChange={(o) => !o && setAdjustFor(null)}
      >
        {adjustFor ? <AdjustForm athleteId={adjustFor} mode="adjust" /> : null}
      </OverlaySheet>
    </PageShell>
  );
}

function pendingBody(t: ReturnType<typeof useT>, p: Pending): string {
  if (p.what === "extras") return t("console.exceptions.waiveBody", { count: p.ids.length });
  return t(`console.exceptions.resolveBody.${p.resolution}`, { count: p.ids.length });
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
        { id: "session", header: t("console.entitlements.col.session"), cell: (x) => x.sessionId },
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

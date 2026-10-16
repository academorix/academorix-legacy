import type { OperatorErasure, OperatorGrant, OperatorTenant } from "@academorix/api";
import {
  useEnterSupportGrant,
  useOperatorCancelAcademyClosure,
  useOperatorCloseAcademy,
  useOperatorErasures,
  useOperatorGrants,
  useOperatorTenants,
  useSupportSession,
} from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { CircleInfo, ShieldExclamation, ShieldKeyhole } from "@gravity-ui/icons";
import { Button, Label, TextArea, TextField } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";

import { SupportConfirmDialog } from "@/components/help/confirm-dialog";
import { notify } from "@/components/platform/notify";
import { SummaryTable } from "@/components/platform/summary-table";
import { ToneChip } from "@/components/dashboard/tone-chip";
import { EmptyNote, ErrorNote, PageHeader, Panel, RowsSkeleton } from "@/components/dashboard/ui";
import { useI18n } from "@/lib/i18n";
import { beginSupportSession, takeSupportEndedNotice } from "@/lib/support-session";

/*
 * The Operator Console inside the console (spec 046, criteria 3.1, 5.4, 5.5): shown only when
 * the server's Operator Flag is set (`supportSession().operator`). Academies (name, slug,
 * plan, status, usage counts — never a person's name), open Support Grants, and Enter: the
 * returned credential is kept for this tab (`beginSupportSession`) and the console reloads as
 * the member, under the Impersonation Banner.
 */

export function OperatorView() {
  const { t } = useI18n();
  const session = useSupportSession();
  const operator = session.data?.operator === true && !session.data.actingFor;
  // Criterion 5.3: the server's answer — this sign-in completed a second factor. The operator
  // endpoints refuse without it regardless; this only picks the state to show.
  const factor = operator && session.data?.operatorFactor === true;

  // Back from a session the server ended (revoked / expired): say so once.
  useEffect(() => {
    if (takeSupportEndedNotice()) notify.warning(t("support.banner.ended"));
  }, [t]);

  if (session.isPending) return <RowsSkeleton label={t("support.operator.title")} rows={6} />;
  if (!operator)
    return (
      <div className="mx-auto max-w-2xl space-y-6" data-testid="operator-no-access">
        <PageHeader title={t("support.operator.title")} />
        <p className="flex items-start gap-2 rounded-lg border border-separator px-4 py-4 text-sm">
          <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
          <span>{t("support.console.notOperator")}</span>
        </p>
      </div>
    );
  if (!factor)
    return (
      <div className="mx-auto max-w-2xl space-y-6" data-testid="operator-factor-required">
        <PageHeader title={t("support.operator.title")} />
        <div
          className="flex items-start gap-3 rounded-lg border border-separator px-4 py-4"
          role="status"
        >
          <ShieldKeyhole aria-hidden className="mt-0.5 size-5 shrink-0 text-warning" />
          <div className="space-y-2">
            <p className="text-sm font-semibold">{t("support.operator.factorRequired")}</p>
            <p className="type-small text-muted">{t("support.operator.factorRequiredBody")}</p>
            <Link
              className="type-small inline-block font-semibold underline-offset-4 hover:underline"
              to="/me/security"
            >
              {t("support.operator.factorRequiredLink")}
            </Link>
          </div>
        </div>
      </div>
    );
  return <OperatorConsole />;
}

function OperatorConsole() {
  const { t } = useI18n();
  return (
    <div className="space-y-6">
      <PageHeader
        description={t("support.operator.secondFactor")}
        title={t("support.operator.title")}
      />
      <GrantsPanel />
      <TenantsPanel />
      <ErasuresPanel />
    </div>
  );
}

function TenantsPanel() {
  const { t, format } = useI18n();
  const q = useOperatorTenants();
  const [closing, setClosing] = useState<{ tenant: OperatorTenant; cancel: boolean } | null>(null);
  const n = (v: number | null) => (v === null ? "—" : format.number(v));

  const columns = useMemo(
    () => [
      {
        id: "name",
        header: t("support.operator.column.name"),
        cell: (a: OperatorTenant) => (
          <span>
            <span className="block font-semibold" dir="auto">
              {a.name}
            </span>
            <span className="type-small font-mono text-muted" dir="ltr">
              {a.slug}
            </span>
          </span>
        ),
      },
      {
        id: "plan",
        header: t("support.operator.column.plan"),
        cell: (a: OperatorTenant) => (
          <span className="text-sm">
            {a.plan ?? "—"}
            {a.planStatus ? (
              <span className="type-small block text-muted">{a.planStatus}</span>
            ) : null}
          </span>
        ),
      },
      {
        id: "status",
        header: t("support.operator.column.status"),
        cell: (a: OperatorTenant) => <span className="text-sm">{a.status}</span>,
      },
      {
        id: "usage",
        header: t("support.console.column.usage"),
        cell: (a: OperatorTenant) => (
          <span className="type-small text-muted">
            {t("support.operator.usage", {
              branches: n(a.usage.branches),
              athletes: n(a.usage.athletes),
              staff: n(a.usage.staffLogins),
            })}
          </span>
        ),
      },
      {
        id: "closure",
        header: <span className="sr-only">{t("support.operator.closure.column")}</span>,
        align: "end" as const,
        cell: (a: OperatorTenant) =>
          a.status === "active" || a.status === "setup" || a.status === "closing" ? (
            <Button
              aria-label={`${t(
                a.status === "closing"
                  ? "support.operator.closure.cancel"
                  : "support.operator.closure.close",
              )} — ${a.name}`}
              className="min-h-11 sm:min-h-9"
              size="sm"
              variant={a.status === "closing" ? "secondary" : "danger-soft"}
              onPress={() => setClosing({ tenant: a, cancel: a.status === "closing" })}
            >
              {t(
                a.status === "closing"
                  ? "support.operator.closure.cancel"
                  : "support.operator.closure.close",
              )}
            </Button>
          ) : null,
      },
    ],
    [t, n],
  );

  return (
    <Panel bodyClassName="px-0 pb-0" title={t("support.operator.tenants")}>
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <div className="px-4 pb-4">
          <RowsSkeleton label={t("support.operator.tenants")} rows={5} />
        </div>
      ) : q.data.length === 0 ? (
        <div className="px-4 pb-4">
          <EmptyNote title={t("support.operator.tenants")} />
        </div>
      ) : (
        <SummaryTable
          caption={t("support.operator.tenants")}
          columns={columns}
          minWidth={720}
          rows={q.data}
          getRowId={(a) => a.id}
        />
      )}
      <ClosureDialog target={closing} onClose={() => setClosing(null)} />
    </Panel>
  );
}

/** Close an academy (or cancel its closure) with a written reason, recorded in its audit log. */
function ClosureDialog({
  target,
  onClose,
}: {
  target: { tenant: OperatorTenant; cancel: boolean } | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const close = useOperatorCloseAcademy();
  const cancel = useOperatorCancelAcademyClosure();
  const [reason, setReason] = useState("");
  const verb = target?.cancel ? "cancel" : "close";
  return (
    <SupportConfirmDialog
      body={
        target ? (
          <div className="space-y-3">
            <p>{t(`support.operator.closure.${verb}Body`, { name: target.tenant.name })}</p>
            <TextField isRequired value={reason} onChange={setReason}>
              <Label>{t("support.operator.closure.reason")}</Label>
              <TextArea maxLength={500} rows={3} />
            </TextField>
          </div>
        ) : null
      }
      confirmLabel={t(`support.operator.closure.${verb}`)}
      isOpen={target !== null}
      title={t(`support.operator.closure.${verb}Title`)}
      tone={target?.cancel ? "accent" : "danger"}
      onConfirm={async () => {
        if (!target) return;
        const input = { tenantId: target.tenant.id, reason: reason.trim() };
        await (target.cancel ? cancel.mutateAsync(input) : close.mutateAsync(input));
        notify.success(
          t(`support.operator.closure.${verb}Done`, { name: target.tenant.name }),
        );
        setReason("");
      }}
      onOpenChange={(o) => {
        if (!o) {
          setReason("");
          onClose();
        }
      }}
    />
  );
}

/** Academies that are closing, erasing or erased, and what each service reported. */
function ErasuresPanel() {
  const { t, format } = useI18n();
  const q = useOperatorErasures();
  const date = (iso: string | null) => (iso ? format.date(iso, "medium") : "—");

  const columns = useMemo(
    () => [
      {
        id: "name",
        header: t("support.operator.column.name"),
        cell: (a: OperatorErasure) => (
          <span className="block font-semibold" dir="auto">
            {a.name}
          </span>
        ),
      },
      {
        id: "status",
        header: t("support.operator.column.status"),
        cell: (a: OperatorErasure) => (
          <ToneChip
            label={t.dynamic(`support.operator.erasure.status.${a.status}`, a.status)}
            tone={a.status === "erased" ? "default" : a.status === "erasing" ? "warning" : "danger"}
          />
        ),
      },
      {
        id: "source",
        header: t("support.operator.erasure.source"),
        cell: (a: OperatorErasure) => (
          <span className="text-sm">
            {a.source ? t.dynamic(`support.operator.erasure.by.${a.source}`, a.source) : "—"}
          </span>
        ),
      },
      {
        id: "dates",
        header: t("support.operator.erasure.dates"),
        cell: (a: OperatorErasure) => (
          <span className="type-small whitespace-nowrap text-muted">
            {t("support.operator.erasure.datesValue", {
              closing: date(a.closingAt),
              erase: date(a.eraseAfter),
            })}
          </span>
        ),
      },
      {
        id: "progress",
        header: t("support.operator.erasure.progress"),
        cell: (a: OperatorErasure) => {
          const blocked = a.steps.filter((s) => s.status === "blocked").map((s) => s.service);
          const kept = a.steps.filter((s) => s.status === "kept").length;
          return (
            <span className="type-small block max-w-72 text-muted">
              {a.status === "closing"
                ? t("support.operator.erasure.grace")
                : t("support.operator.erasure.progressValue", {
                    reported: format.number(a.steps.length),
                    waiting: format.number(a.waitingFor.length),
                    kept: format.number(kept),
                  })}
              {blocked.length ? (
                <span className="block text-danger">
                  {t("support.operator.erasure.blocked", { services: blocked.join(", ") })}
                </span>
              ) : null}
            </span>
          );
        },
      },
    ],
    [t, format],
  );

  return (
    <Panel bodyClassName="px-0 pb-0" title={t("support.operator.erasure.title")}>
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <div className="px-4 pb-4">
          <RowsSkeleton label={t("support.operator.erasure.title")} rows={3} />
        </div>
      ) : q.data.length === 0 ? (
        <div className="px-4 pb-4">
          <EmptyNote title={t("support.operator.erasure.none")} />
        </div>
      ) : (
        <SummaryTable
          caption={t("support.operator.erasure.title")}
          columns={columns}
          minWidth={880}
          rows={q.data}
          getRowId={(a) => a.tenantId}
        />
      )}
    </Panel>
  );
}

function GrantsPanel() {
  const { t, format } = useI18n();
  const q = useOperatorGrants();
  const [entering, setEntering] = useState<OperatorGrant | null>(null);

  const columns = useMemo(
    () => [
      {
        id: "scope",
        header: t("support.grant.scope"),
        cell: (g: OperatorGrant) => (
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-medium">{t(`support.grant.scope.${g.scope}`)}</span>
            {g.special ? (
              <ToneChip
                icon={ShieldExclamation}
                label={t("support.grants.special")}
                tone="danger"
              />
            ) : null}
          </span>
        ),
      },
      {
        id: "name",
        header: t("support.operator.column.name"),
        cell: (g: OperatorGrant) => <bdi dir="auto">{g.tenantName ?? "—"}</bdi>,
      },
      {
        id: "grantor",
        header: t("support.operator.column.grantor"),
        cell: (g: OperatorGrant) => <bdi dir="auto">{g.grantorName}</bdi>,
      },
      {
        id: "member",
        header: t("support.console.column.member"),
        cell: (g: OperatorGrant) => <bdi dir="auto">{g.impersonatedName}</bdi>,
      },
      {
        id: "reason",
        header: t("support.operator.column.reason"),
        cell: (g: OperatorGrant) => (
          <span className="line-clamp-3 max-w-72 break-words text-sm" dir="auto">
            {g.reason}
          </span>
        ),
      },
      {
        id: "expires",
        header: t("support.operator.column.expires"),
        align: "end" as const,
        cell: (g: OperatorGrant) => (
          <span className="type-data whitespace-nowrap text-sm">
            {format.dateTime(g.expiresAt)}
          </span>
        ),
      },
      {
        id: "enter",
        header: <span className="sr-only">{t("support.operator.enter")}</span>,
        align: "end" as const,
        cell: (g: OperatorGrant) => (
          <Button
            aria-label={`${t("support.operator.enter")} — ${g.impersonatedName}`}
            className="min-h-11 sm:min-h-9"
            size="sm"
            onPress={() => setEntering(g)}
          >
            <ShieldKeyhole aria-hidden className="size-4" />
            {t("support.operator.enter")}
          </Button>
        ),
      },
    ],
    [t, format],
  );

  return (
    <Panel bodyClassName="px-0 pb-0" title={t("support.operator.grants")}>
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <div className="px-4 pb-4">
          <RowsSkeleton label={t("support.operator.grants")} rows={3} />
        </div>
      ) : q.data.length === 0 ? (
        <div className="px-4 pb-4">
          <EmptyNote title={t("support.operator.noGrants")} />
        </div>
      ) : (
        <SummaryTable
          caption={t("support.operator.grants")}
          columns={columns}
          minWidth={960}
          rows={q.data}
          getRowId={(g) => g.id}
        />
      )}
      <EnterDialog grant={entering} onClose={() => setEntering(null)} />
    </Panel>
  );
}

function EnterDialog({ grant, onClose }: { grant: OperatorGrant | null; onClose: () => void }) {
  const { t } = useI18n();
  const track = useTrack();
  const enter = useEnterSupportGrant();
  return (
    <SupportConfirmDialog
      body={grant ? t("support.operator.enterConfirm", { name: grant.impersonatedName }) : null}
      confirmLabel={t("support.operator.enter")}
      isOpen={grant !== null}
      title={t("support.operator.enter")}
      tone="accent"
      onConfirm={async () => {
        if (!grant) return;
        const entered = await enter.mutateAsync(grant.id);
        track("support_grant", {
          event: "entered",
          scope: grant.scope,
          // Hours left on the grant at entry (the operator view carries no original duration).
          duration_hours: Math.max(
            0,
            Math.ceil((Date.parse(grant.expiresAt) - Date.now()) / 3_600_000),
          ),
          special: grant.special,
        });
        beginSupportSession(entered.token);
      }}
      onOpenChange={(o) => !o && onClose()}
    />
  );
}

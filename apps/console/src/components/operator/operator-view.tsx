import type { OperatorGrant } from "@academorix/api";
import {
  useEnterSupportGrant,
  useOperatorGrants,
  useOperatorTenants,
  useSupportSession,
} from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { CircleInfo, ShieldExclamation, ShieldKeyhole } from "@gravity-ui/icons";
import { Button, Table, toast } from "@heroui/react";
import { useEffect, useState } from "react";
import { Link } from "react-router";

import { SupportConfirmDialog } from "@/components/help/confirm-dialog";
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
    if (takeSupportEndedNotice()) toast.warning(t("support.banner.ended"));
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
    </div>
  );
}

function TenantsPanel() {
  const { t, format } = useI18n();
  const q = useOperatorTenants();
  const n = (v: number | null) => (v === null ? "—" : format.number(v));
  return (
    <Panel bodyClassName="px-0 pb-0" title={t("support.operator.tenants")}>
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <div className="px-4 pb-4">
          <RowsSkeleton label={t("support.operator.tenants")} rows={5} />
        </div>
      ) : (
        <Table variant="secondary">
          <Table.ScrollContainer>
            <Table.Content aria-label={t("support.operator.tenants")} className="min-w-[720px]">
              <Table.Header>
                <Table.Column isRowHeader>{t("support.operator.column.name")}</Table.Column>
                <Table.Column>{t("support.operator.column.plan")}</Table.Column>
                <Table.Column>{t("support.operator.column.status")}</Table.Column>
                <Table.Column>{t("support.console.column.usage")}</Table.Column>
              </Table.Header>
              <Table.Body
                renderEmptyState={() => <EmptyNote title={t("support.operator.tenants")} />}
              >
                {q.data.map((a) => (
                  <Table.Row key={a.id} id={a.id}>
                    <Table.Cell>
                      <span className="block font-semibold" dir="auto">
                        {a.name}
                      </span>
                      <span className="type-small font-mono text-muted" dir="ltr">
                        {a.slug}
                      </span>
                    </Table.Cell>
                    <Table.Cell className="text-sm">
                      {a.plan ?? "—"}
                      {a.planStatus ? (
                        <span className="type-small block text-muted">{a.planStatus}</span>
                      ) : null}
                    </Table.Cell>
                    <Table.Cell className="text-sm">{a.status}</Table.Cell>
                    <Table.Cell className="type-small text-muted">
                      {t("support.operator.usage", {
                        branches: n(a.usage.branches),
                        athletes: n(a.usage.athletes),
                        staff: n(a.usage.staffLogins),
                      })}
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
      )}
    </Panel>
  );
}

function GrantsPanel() {
  const { t, format } = useI18n();
  const q = useOperatorGrants();
  const [entering, setEntering] = useState<OperatorGrant | null>(null);
  return (
    <Panel bodyClassName="px-0 pb-0" title={t("support.operator.grants")}>
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <div className="px-4 pb-4">
          <RowsSkeleton label={t("support.operator.grants")} rows={3} />
        </div>
      ) : (
        <Table variant="secondary">
          <Table.ScrollContainer>
            <Table.Content aria-label={t("support.operator.grants")} className="min-w-[960px]">
              <Table.Header>
                <Table.Column isRowHeader>{t("support.grant.scope")}</Table.Column>
                <Table.Column>{t("support.operator.column.name")}</Table.Column>
                <Table.Column>{t("support.operator.column.grantor")}</Table.Column>
                <Table.Column>{t("support.console.column.member")}</Table.Column>
                <Table.Column>{t("support.operator.column.reason")}</Table.Column>
                <Table.Column>{t("support.operator.column.expires")}</Table.Column>
                <Table.Column className="text-end">
                  <span className="sr-only">{t("support.operator.enter")}</span>
                </Table.Column>
              </Table.Header>
              <Table.Body
                renderEmptyState={() => <EmptyNote title={t("support.operator.noGrants")} />}
              >
                {q.data.map((g) => (
                  <Table.Row key={g.id} id={g.id}>
                    <Table.Cell>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-medium">
                          {t(`support.grant.scope.${g.scope}`)}
                        </span>
                        {g.special ? (
                          <ToneChip
                            icon={ShieldExclamation}
                            label={t("support.grants.special")}
                            tone="danger"
                          />
                        ) : null}
                      </span>
                    </Table.Cell>
                    <Table.Cell className="text-sm">
                      <bdi dir="auto">{g.tenantName ?? "—"}</bdi>
                    </Table.Cell>
                    <Table.Cell className="text-sm">
                      <bdi dir="auto">{g.grantorName}</bdi>
                    </Table.Cell>
                    <Table.Cell className="text-sm">
                      <bdi dir="auto">{g.impersonatedName}</bdi>
                    </Table.Cell>
                    <Table.Cell className="max-w-72 text-sm">
                      <span className="line-clamp-3 break-words" dir="auto">
                        {g.reason}
                      </span>
                    </Table.Cell>
                    <Table.Cell className="type-data text-sm whitespace-nowrap">
                      {format.dateTime(g.expiresAt)}
                    </Table.Cell>
                    <Table.Cell className="text-end">
                      <Button
                        aria-label={`${t("support.operator.enter")} — ${g.impersonatedName}`}
                        className="min-h-11 sm:min-h-9"
                        size="sm"
                        onPress={() => setEntering(g)}
                      >
                        <ShieldKeyhole aria-hidden className="size-4" />
                        {t("support.operator.enter")}
                      </Button>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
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

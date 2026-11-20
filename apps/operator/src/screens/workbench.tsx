import { useOperatorTenant } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useState } from "react";
import { Link, useParams } from "react-router";

import { useI18n } from "@/lib/i18n";
import { diagnostics, diagnosticsText } from "@/lib/workbench";
import {
  Facts,
  LoadError,
  Loading,
  PageHeader,
  RefreshAction,
  Section,
  StatusNote,
  SummaryTable,
} from "@/ui";

/*
 * Workbench (R1-108a, board OpsWorkbench): one academy's technical facts, read-only: ids, codes,
 * states, usage against limits, flag overrides, open support access and the operator trail's
 * action codes. Everything comes from the academy's detail read; names, addresses and free text
 * are left out, so the copied diagnostics are safe to paste into a ticket (lib/workbench.ts).
 * The academy's event log and request log need a server read that does not exist yet.
 */
export function WorkbenchScreen() {
  const { t, format } = useI18n();
  const { id = "" } = useParams();
  const q = useOperatorTenant(id);
  const [copied, setCopied] = useState<"idle" | "done" | "failed">("idle");
  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  const d = diagnostics(q.data);
  const code = (v: string | number | boolean | null | undefined) => (
    <code dir="ltr">{v === null || v === undefined ? "—" : String(v)}</code>
  );
  const date = (iso: string | null) => (iso ? format.dateTime(iso) : "—");
  const ratio = (used: number | null, limit: number | null) =>
    `${used === null ? "—" : format.number(used)} / ${
      limit === null ? t("ops.detail.unlimited") : format.number(limit)
    }`;

  const copy = () => {
    void navigator.clipboard.writeText(diagnosticsText(q.data)).then(
      () => setCopied("done"),
      () => setCopied("failed"),
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <>
            <RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />
            <Button size="sm" variant="secondary" onPress={copy}>
              {t("ops.workbench.copy")}
            </Button>
            <Link className="button button--secondary button--sm" to={`/tenants/${id}`}>
              {t("ops.workbench.back")}
            </Link>
          </>
        }
        description={t("ops.workbench.note")}
        title={t("ops.workbench.title", { slug: d.academy.slug })}
      />
      {copied === "done" ? <StatusNote status="success" title={t("ops.workbench.copied")} /> : null}
      {copied === "failed" ? (
        <StatusNote status="danger" title={t("ops.workbench.copyFailed")} />
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t("ops.workbench.identity")}>
          <Facts
            items={[
              { label: t("ops.workbench.id"), value: code(d.academy.id) },
              { label: t("ops.tenants.col.slug"), value: code(d.academy.slug) },
              { label: t("ops.workbench.status"), value: code(d.academy.status) },
              { label: t("ops.tenants.col.plan"), value: code(d.academy.plan) },
              { label: t("ops.workbench.planStatus"), value: code(d.academy.planStatus) },
              { label: t("ops.workbench.region"), value: code(d.academy.dataRegion) },
              { label: t("ops.tenants.col.country"), value: code(d.academy.country) },
              { label: t("ops.tenants.col.created"), value: date(d.academy.createdAt) },
              { label: t("ops.workbench.liveAt"), value: date(d.academy.liveAt) },
            ]}
          />
        </Section>
        <Section title={t("ops.workbench.usage")}>
          <Facts
            items={[
              {
                label: t("ops.tenants.col.branches"),
                value: ratio(d.usage.branches, d.limits.branches),
              },
              {
                label: t("ops.tenants.col.athletes"),
                value: ratio(d.usage.athletes, d.limits.athletes),
              },
              {
                label: t("ops.tenants.col.staffLogins"),
                value: ratio(d.usage.staffLogins, d.limits.staffLogins),
              },
            ]}
          />
        </Section>
        <Section title={t("ops.workbench.flags")}>
          {d.flags.length === 0 ? (
            <p className="text-sm text-muted">{t("ops.detail.noFlags")}</p>
          ) : (
            <Facts items={d.flags.map((f) => ({ label: f.key, value: code(f.value) }))} />
          )}
        </Section>
        <Section title={t("ops.workbench.grants")}>
          {d.grants.length === 0 ? (
            <p className="text-sm text-muted">{t("ops.detail.noGrants")}</p>
          ) : (
            <Facts
              items={d.grants.map((g) => ({
                label: g.id,
                value: `${g.scope}${g.special ? " · special" : ""} · ${date(g.expiresAt)}`,
              }))}
            />
          )}
        </Section>
      </div>
      <Section title={t("ops.workbench.trail")}>
        {d.trail.length === 0 ? (
          <p className="text-sm text-muted">{t("ops.workbench.noTrail")}</p>
        ) : (
          <SummaryTable
            caption={t("ops.workbench.trail")}
            columns={[
              { id: "at", header: t("ops.workbench.when"), cell: (e) => date(e.at) },
              { id: "kind", header: t("ops.workbench.kind"), cell: (e) => code(e.kind) },
              { id: "action", header: t("ops.workbench.action"), cell: (e) => code(e.action) },
            ]}
            rows={d.trail.map((e, n) => ({ ...e, n }))}
            getRowId={(e) => String(e.n)}
          />
        )}
      </Section>
      <StatusNote
        body={t("ops.workbench.logsBody")}
        status="default"
        title={t("ops.workbench.logsTitle")}
      />
    </div>
  );
}

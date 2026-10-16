import { notify, ResourceKpis } from "@/components/platform";
import {
  newIdempotencyKey,
  type SessionCreditLotState,
  type SessionCreditLotView,
} from "@academorix/api";
import {
  useAdminAthletes,
  useGrantSessionCredits,
  useSessionCredits,
  useVoidSessionCredits,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { CircleCheck, CircleInfo, Clock, TriangleExclamation } from "@gravity-ui/icons";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { useT } from "@/lib/i18n";

import { ResourcePageHeader, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import { ReasonDialog } from "../reason-dialog";
import { ToneChip, type ChipTone } from "../tone-chip";

/*
 * /commerce/session-credits — sessions a family prepaid (a paid session pack) or staff granted:
 * how many are left, when they lapse, and what used them. A paid pack grants its credits by
 * itself and an attended session spends one from the lot that expires first (an athlete whose
 * membership is active keeps his credits), so this page is the audit view plus the two staff
 * actions: grant credits (with a reason) and void what is left on a lot. Needs `finance.manage`
 * to write; `orders.manage` staff may read.
 */

type Translate = ReturnType<typeof useT>;

const STATE_STYLE: Record<SessionCreditLotState, { tone: ChipTone; icon: typeof CircleInfo }> = {
  active: { tone: "success", icon: CircleCheck },
  used: { tone: "default", icon: CircleInfo },
  expired: { tone: "warning", icon: Clock },
  void: { tone: "default", icon: TriangleExclamation },
};

const stateLabel = (t: Translate, s: SessionCreditLotState) =>
  ({
    active: t("console.commerce.sessionCredits.state.active"),
    used: t("console.commerce.sessionCredits.state.used"),
    expired: t("console.commerce.sessionCredits.state.expired"),
    void: t("console.commerce.sessionCredits.state.void"),
  })[s];

const today = () => new Date().toISOString().slice(0, 10);
const daysUntil = (iso: string) =>
  Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${today()}T00:00:00Z`)) / 86_400_000);

function useColumns() {
  const t = useT();
  return useMemo<readonly ResourceColumn<SessionCreditLotView>[]>(
    () => [
      {
        id: "athlete",
        header: t("console.commerce.sessionCredits.col.athlete"),
        isPrimary: true,
        sortable: true,
        value: (r) => r.athlete.name,
        cell: (r) => (
          <span className="block min-w-0">
            <span className="block font-semibold">{r.athlete.name}</span>
            <span className="type-small block text-muted [overflow-wrap:anywhere]">
              {r.source === "pack"
                ? t("console.commerce.sessionCredits.source.pack", { name: r.reason })
                : t("console.commerce.sessionCredits.source.manual", { reason: r.reason })}
            </span>
          </span>
        ),
      },
      {
        id: "remaining",
        header: t("console.commerce.sessionCredits.col.remaining"),
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.remaining,
        cell: (r) => (
          <span className="type-data font-semibold tabular-nums">
            {t("console.commerce.sessionCredits.ofGranted", {
              remaining: r.remaining,
              granted: r.unitsGranted,
            })}
          </span>
        ),
      },
      {
        id: "used",
        header: t("console.commerce.sessionCredits.col.used"),
        align: "end",
        sortable: true,
        value: (r) => r.used,
        cell: (r) => <span className="type-data tabular-nums">{r.used}</span>,
      },
      {
        id: "expires",
        header: t("console.commerce.sessionCredits.col.expires"),
        sortable: true,
        card: "field",
        value: (r) => r.expiresOn ?? "9999-12-31",
        cell: (r) =>
          r.expiresOn ? (
            <span className="type-data">
              {formatDate(r.expiresOn)}
              {r.state === "active" && daysUntil(r.expiresOn) <= 14 ? (
                <span className="type-small ms-1 text-warning">
                  {t("console.commerce.sessionCredits.inDays", { count: daysUntil(r.expiresOn) })}
                </span>
              ) : null}
            </span>
          ) : (
            <span className="text-muted">{t("console.commerce.sessionCredits.neverLapses")}</span>
          ),
      },
      {
        id: "state",
        header: t("console.commerce.sessionCredits.col.state"),
        sortable: true,
        value: (r) => r.state,
        cell: (r) => (
          <ToneChip
            icon={STATE_STYLE[r.state].icon}
            label={stateLabel(t, r.state)}
            tone={STATE_STYLE[r.state].tone}
          />
        ),
      },
      {
        id: "granted",
        header: t("console.commerce.sessionCredits.col.granted"),
        defaultHidden: true,
        sortable: true,
        value: (r) => r.grantedAt,
        cell: (r) => <span className="type-data">{formatDate(r.grantedAt.slice(0, 10))}</span>,
      },
    ],
    [t],
  );
}

export function SessionCreditsView() {
  const t = useT();
  const navigate = useNavigate();
  const columns = useColumns();
  const q = useSessionCredits();
  const board = q.data;
  const voidLot = useVoidSessionCredits();
  const [voiding, setVoiding] = useState<SessionCreditLotView | null>(null);
  const resource = useResource<SessionCreditLotView>({
    noun: "credit lot",
    plural: "credit lots",
    module: "M6",
    list: {
      data: board?.lots,
      isPending: q.isPending,
      isError: q.isError,
      error: q.error,
      isFetching: q.isFetching,
      refetch: () => void q.refetch(),
    },
  });

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={board?.lots.length}
        description={t("console.commerce.sessionCredits.description")}
        module="M6"
        primary={
          board?.can.grant
            ? {
                label: t("console.commerce.sessionCredits.grant"),
                module: "M6",
                onPress: () => void navigate("grant"),
              }
            : undefined
        }
        status="live"
        title={t("console.commerce.sessionCredits.title")}
      />
      <ResourceKpis
        items={[
          {
            id: "athletes",
            label: t("console.commerce.sessionCredits.kpi.athletes"),
            value: () => board?.summary.athletes ?? 0,
          },
          {
            id: "usable",
            label: t("console.commerce.sessionCredits.kpi.usable"),
            value: () => board?.summary.usable ?? 0,
          },
          {
            id: "soon",
            label: t("console.commerce.sessionCredits.kpi.expiringSoon"),
            warn: "warning",
            value: () => board?.summary.expiringSoon ?? 0,
          },
        ]}
        label={t("console.commerce.sessionCredits.kpi.label")}
        rows={board?.lots ?? null}
      />
      <ResourceTable
        ariaLabel={t("console.commerce.sessionCredits.tableLabel")}
        columns={columns}
        csvFilename="session-credits"
        empty={{ title: t("console.commerce.sessionCredits.empty"), pictogram: "payment" }}
        filters={[
          {
            id: "state",
            label: t("console.commerce.sessionCredits.col.state"),
            allLabel: t("console.commerce.sessionCredits.allStates"),
            options: (["active", "used", "expired", "void"] as const).map((s) => ({
              id: s,
              label: stateLabel(t, s),
            })),
            match: (r, v) => r.state === v,
          },
          {
            id: "source",
            label: t("console.commerce.sessionCredits.col.source"),
            allLabel: t("console.commerce.sessionCredits.allSources"),
            options: [
              { id: "pack", label: t("console.commerce.sessionCredits.sourceLabel.pack") },
              { id: "manual", label: t("console.commerce.sessionCredits.sourceLabel.manual") },
            ],
            match: (r, v) => r.source === v,
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "expires", direction: "ascending" }}
        resource={resource}
        rowActions={[
          {
            id: "void",
            label: t("console.commerce.sessionCredits.void"),
            tone: "danger",
            isAvailable: (r) => r.can.void,
            onAction: (r) => setVoiding(r),
          },
        ]}
        search={(r) => `${r.athlete.name} ${r.reason}`}
        searchPlaceholder={t("console.commerce.sessionCredits.search")}
        selectable={false}
      />
      <ReasonDialog
        body={
          voiding
            ? t("console.commerce.sessionCredits.voidBody", {
                count: voiding.remaining,
                name: voiding.athlete.name,
              })
            : undefined
        }
        confirmLabel={t("console.commerce.sessionCredits.void")}
        isOpen={voiding !== null}
        title={t("console.commerce.sessionCredits.voidTitle")}
        onConfirm={async (reason) => {
          if (!voiding) return;
          await voidLot.mutateAsync({ lotId: voiding.id, reason });
          notify.success(t("console.commerce.sessionCredits.toast.voided"), {
            description: voiding.athlete.name,
          });
        }}
        onOpenChange={(o) => !o && setVoiding(null)}
      />
    </div>
  );
}

// --- grant (drawer) ------------------------------------------------------------------------------

interface GrantValues extends Record<string, unknown> {
  athleteId: string | null;
  units: number | null;
  validityDays: number | null;
  reason: string;
  idempotencyKey: string;
}
interface GrantData {
  athletes: readonly { id: string; label: string; group: string }[];
}

const grantFlow = (t: Translate) =>
  defineCreateFlow<GrantValues, GrantData>({
    id: "commerce.sessionCredits.grant",
    resource: "sessionCredits",
    tier: "drawer",
    module: "M6",
    title: t("console.commerce.sessionCredits.grant"),
    description: t("console.commerce.sessionCredits.flow.description"),
    submitLabel: t("console.commerce.sessionCredits.flow.submit"),
    review: true,
    draft: false,
    initialValues: () => ({
      athleteId: null,
      units: 1,
      validityDays: 90,
      reason: "",
      idempotencyKey: newIdempotencyKey(),
    }),
    steps: [
      {
        id: "credits",
        title: t("console.commerce.sessionCredits.flow.credits"),
        fields: (d) => [
          {
            name: "athleteId",
            label: t("console.commerce.sessionCredits.col.athlete"),
            kind: "select",
            required: true,
            wide: true,
            options: d.athletes.map((a) => ({ id: a.id, label: `${a.label} · ${a.group}` })),
          },
          {
            name: "units",
            label: t("console.commerce.sessionCredits.flow.units"),
            kind: "number",
            min: 1,
            max: 500,
            required: true,
          },
          {
            name: "validityDays",
            label: t("console.commerce.sessionCredits.flow.validityDays"),
            kind: "number",
            min: 1,
            max: 3650,
            description: t("console.commerce.sessionCredits.flow.validityHint"),
          },
          {
            name: "reason",
            label: t("console.commerce.sessionCredits.flow.reason"),
            kind: "textarea",
            required: true,
            wide: true,
            description: t("console.commerce.sessionCredits.flow.reasonHint"),
          },
        ],
        validate: (v): Record<string, string> => {
          const e: Record<string, string> = {};
          if (!v.athleteId) e.athleteId = t("console.commerce.sessionCredits.error.athlete");
          if (!Number.isInteger(v.units) || (v.units ?? 0) < 1 || (v.units ?? 0) > 500)
            e.units = t("console.commerce.sessionCredits.error.units");
          if (
            v.validityDays !== null &&
            (!Number.isInteger(v.validityDays) || v.validityDays < 1 || v.validityDays > 3650)
          )
            e.validityDays = t("console.commerce.sessionCredits.error.validity");
          if (v.reason.trim().length < 5)
            e.reason = t("console.commerce.sessionCredits.error.reason");
          return e;
        },
        summarize: (v, d) => [
          {
            label: t("console.commerce.sessionCredits.col.athlete"),
            value: d.athletes.find((a) => a.id === v.athleteId)?.label ?? "—",
          },
          {
            label: t("console.commerce.sessionCredits.flow.units"),
            value: String(v.units ?? 0),
          },
          {
            label: t("console.commerce.sessionCredits.col.expires"),
            value:
              v.validityDays === null
                ? t("console.commerce.sessionCredits.neverLapses")
                : t("console.commerce.sessionCredits.flow.validFor", { count: v.validityDays }),
          },
        ],
      },
    ],
  });

export function SessionCreditsGrantRoute() {
  const t = useT();
  const flow = useMemo(() => grantFlow(t), [t]);
  const athletes = useAdminAthletes();
  const grant = useGrantSessionCredits();
  const data: GrantData | undefined = athletes.data
    ? {
        athletes: athletes.data
          .filter((a) => a.athlete.status === "active")
          .map((a) => ({
            id: a.athlete.id,
            label: `${a.athlete.firstName} ${a.athlete.lastName}`,
            group: a.teams[0]?.name ?? t("console.commerce.sessionCredits.noTeam"),
          })),
      }
    : undefined;
  return (
    <CreateFlow
      data={data}
      flow={flow}
      onSubmit={async (v) => {
        const lot = await grant.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          athleteId: v.athleteId as Id<"athlete">,
          units: v.units ?? 0,
          validityDays: v.validityDays,
          reason: v.reason.trim(),
        });
        notify.success(t("console.commerce.sessionCredits.toast.granted"), {
          description: `${lot.athlete.name} · ${lot.unitsGranted}`,
        });
        return { to: "/commerce/session-credits" };
      }}
    />
  );
}

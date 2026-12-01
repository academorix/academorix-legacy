import { EmptyState } from "@/components/platform/empty-state";
import type { SupportGrant, SupportGrantStatus } from "@academorix/api";
import { useRevokeSupportGrant, useSupportGrants } from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { CircleCheck, CircleXmark, LockOpen, ShieldExclamation, Xmark } from "@gravity-ui/icons";
import { Sheet } from "@heroui-pro/react/sheet";
import { Button, Card } from "@heroui/react";
import { useState } from "react";

import { OverlaySheet, useOptionalOverlayLayer } from "@/components/dashboard/drawer";
import { notify } from "@/components/platform/notify";
import { ToneChip, type ChipTone } from "@/components/dashboard/tone-chip";
import { ErrorNote, PageHeader, RowsSkeleton } from "@/components/dashboard/ui";
import { useI18n } from "@/components/i18n/i18n";

import { SupportActivity } from "./activity";
import { SupportConfirmDialog } from "./confirm-dialog";
import { GrantAccessForm } from "./grant-access";

/*
 * Support access (spec 046, criteria 2.2, 4.3) — `/help/support-access`, where the "support
 * entered your account" notification links. Every grant the member gave (an owner / admin also
 * sees the academy's): status, what support did (sessions, last action), Revoke while active,
 * and the full activity per grant.
 */

const STATUS: Record<SupportGrantStatus, { tone: ChipTone; icon: typeof LockOpen }> = {
  active: { tone: "warning", icon: LockOpen },
  revoked: { tone: "default", icon: CircleXmark },
  expired: { tone: "default", icon: CircleCheck },
};

export function SupportAccessView() {
  const { t } = useI18n();
  const q = useSupportGrants();
  const [granting, setGranting] = useState(false);
  const [activityFor, setActivityFor] = useState<SupportGrant | null>(null);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        actions={
          <Button className="min-h-11 sm:min-h-9" onPress={() => setGranting(true)}>
            <LockOpen aria-hidden className="size-4" />
            {t("support.help.grantAccess")}
          </Button>
        }
        description={t("support.grant.intro")}
        title={t("support.grants.title")}
      />

      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <RowsSkeleton label={t("support.grants.title")} rows={4} />
      ) : q.data.length === 0 ? (
        <EmptyState title={t("support.grants.empty")} />
      ) : (
        <ul className="space-y-3" data-testid="support-grants">
          {q.data.map((g) => (
            <li key={g.id}>
              <GrantCard grant={g} onActivity={() => setActivityFor(g)} />
            </li>
          ))}
        </ul>
      )}

      <OverlaySheet
        ariaLabel={t("support.grant.title")}
        isOpen={granting}
        size="sm"
        onOpenChange={setGranting}
      >
        <SheetTitle title={t("support.grant.title")} onClose={() => setGranting(false)} />
        <Sheet.Body className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <GrantAccessForm onDone={() => setGranting(false)} />
        </Sheet.Body>
      </OverlaySheet>

      <OverlaySheet
        ariaLabel={t("support.grants.activity")}
        isOpen={activityFor !== null}
        size="md"
        onOpenChange={(o) => !o && setActivityFor(null)}
      >
        <SheetTitle title={t("support.grants.activity")} onClose={() => setActivityFor(null)} />
        <Sheet.Body className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {activityFor ? <SupportActivity grantId={activityFor.id} /> : null}
        </Sheet.Body>
      </OverlaySheet>
    </div>
  );
}

function SheetTitle({ title, onClose }: { title: string; onClose: () => void }) {
  const { t } = useI18n();
  // Through the layer, so unsaved edits (the grant form) ask "Discard unsaved changes?" first.
  const layer = useOptionalOverlayLayer();
  return (
    <Sheet.Header className="flex flex-row items-center gap-2 border-b border-separator pt-[max(1rem,env(safe-area-inset-top))] pb-3">
      <Sheet.Heading className="type-h3 min-w-0 flex-1 truncate">{title}</Sheet.Heading>
      <Button
        isIconOnly
        aria-label={t("support.console.close")}
        className="-me-1.5 size-11 shrink-0 sm:size-9"
        size="sm"
        variant="ghost"
        onPress={() => (layer ? layer.requestClose() : onClose())}
      >
        <Xmark aria-hidden className="size-4" />
      </Button>
    </Sheet.Header>
  );
}

function GrantCard({ grant: g, onActivity }: { grant: SupportGrant; onActivity: () => void }) {
  const { t, format } = useI18n();
  const track = useTrack();
  const revoke = useRevokeSupportGrant();
  const [confirming, setConfirming] = useState(false);
  const status = STATUS[g.status];
  const lastAction = g.activity.lastActionAt;

  return (
    <Card className="gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{t(`support.grant.scope.${g.scope}`)}</span>
            <ToneChip
              icon={status.icon}
              label={t(`support.grants.status.${g.status}`)}
              tone={status.tone}
            />
            {g.special ? (
              <ToneChip
                icon={ShieldExclamation}
                label={t("support.grants.special")}
                tone="danger"
              />
            ) : null}
          </div>
          <p className="type-small break-words" dir="auto">
            {g.reason}
          </p>
          <p className="type-small text-muted">
            {g.status === "active"
              ? t("support.grants.expires", { time: format.dateTime(g.expiresAt) })
              : t("support.grants.ended", { time: format.dateTime(g.endedAt ?? g.expiresAt) })}
            {" · "}
            <bdi dir="auto">{g.grantor.name}</bdi>
          </p>
          <p className="type-small text-muted">
            {t("support.grants.sessions", { count: g.activity.sessions })}
            {lastAction
              ? ` · ${t("support.grants.lastAction", { time: format.relative(lastAction) })}`
              : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            className="min-h-11 sm:min-h-9"
            size="sm"
            variant="secondary"
            onPress={onActivity}
          >
            {t("support.grants.activity")}
          </Button>
          {g.status === "active" && g.canRevoke ? (
            <Button
              className="min-h-11 sm:min-h-9"
              size="sm"
              variant="danger-soft"
              onPress={() => setConfirming(true)}
            >
              {t("support.grants.revoke")}
            </Button>
          ) : null}
        </div>
      </div>
      <SupportConfirmDialog
        body={t("support.grants.revokeConfirm")}
        confirmLabel={t("support.grants.revoke")}
        isOpen={confirming}
        title={t("support.grants.revoke")}
        onConfirm={async () => {
          const r = await revoke.mutateAsync(g.id);
          track("support_grant", {
            event: "revoked",
            scope: r.scope,
            duration_hours: r.hours,
            special: r.special,
          });
          notify.success(t("support.grants.revoked"));
        }}
        onOpenChange={setConfirming}
      />
    </Card>
  );
}

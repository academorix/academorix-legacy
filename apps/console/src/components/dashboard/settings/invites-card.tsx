import type { StaffInviteView } from "@academorix/api";
import { useRevokeStaffInvite, useStaffInvites } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { notify } from "@/components/platform/notify";
import { useI18n } from "@/lib/i18n";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { ErrorNote, RowsSkeleton } from "../ui";
import { useRoleLabel } from "./custom-roles-card";
import { SettingsCard, SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → Users & access → Invite staff (S.9, BL 2.4): the academy's staff invites
 * (`GET /iam/invites`), "Invite staff" (the same `createStaffInvite` drawer as /staff/invite,
 * mounted at /settings/users/invite) and revoking a pending invite (`PUT /iam/invites/:id/revoke`).
 * Who may invite is the server's answer (`canInvite`); open invites count against the plan.
 */

export function InvitesCard() {
  const { t, formatLocale } = useI18n();
  const navigate = useNavigate();
  const invites = useStaffInvites();
  const roleLabel = useRoleLabel();
  const revoke = useRevokeStaffInvite();
  const [confirm, setConfirm] = useState<StaffInviteView | null>(null);
  const date = new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium" });
  const pending = (invites.data?.invites ?? []).filter((i) => i.status === "pending");
  const canInvite = invites.data?.canInvite ?? false;

  return (
    <SettingsCard
      flush
      action={
        canInvite ? (
          <Button size="sm" variant="secondary" onPress={() => void navigate("invite")}>
            {t("console.users.invite.action")}
          </Button>
        ) : null
      }
      helper={
        invites.data
          ? t("console.users.invite.logins", {
              used: invites.data.staffLogins.used,
              pending: invites.data.staffLogins.pending,
            })
          : undefined
      }
      title={t("console.users.inviteTitle")}
    >
      {invites.isPending ? (
        <div className="p-4">
          <RowsSkeleton label={t("console.users.invite.loading")} rows={2} />
        </div>
      ) : invites.isError ? (
        <ErrorNote error={invites.error} onRetry={() => void invites.refetch()} />
      ) : pending.length === 0 ? (
        <p className="type-small px-4 py-6 text-center text-muted">
          {t("console.users.invite.none")}
        </p>
      ) : (
        <SettingsRows>
          {pending.map((i) => (
            <SettingsRow
              key={i.id}
              description={t("console.users.invite.row", {
                email: i.email,
                role: i.role.startsWith("custom:")
                  ? roleLabel(i.role)
                  : t.dynamic(`console.onb.staff.role.${i.role}`, i.role),
                date: date.format(new Date(i.expiresAt)),
              })}
              label={i.name || i.email}
              trailing={
                canInvite ? (
                  <Button
                    aria-label={t("console.users.invite.revokeLabel", { name: i.name || i.email })}
                    size="sm"
                    variant="tertiary"
                    onPress={() => setConfirm(i)}
                  >
                    {t("console.users.invite.revoke")}
                  </Button>
                ) : null
              }
            />
          ))}
        </SettingsRows>
      )}
      <ConfirmDialog
        isOpen={confirm !== null}
        spec={
          confirm
            ? {
                title: t("console.users.invite.revokeTitle"),
                body: t("console.users.invite.revokeBody", { email: confirm.email }),
                confirmLabel: t("console.users.invite.revoke"),
              }
            : null
        }
        onConfirm={async () => {
          if (!confirm) return;
          try {
            await revoke.mutateAsync({ inviteId: confirm.id });
            notify.success(t("console.users.invite.revoked", { email: confirm.email }));
          } catch (e) {
            notify.apiError(e);
          }
        }}
        onOpenChange={(open) => !open && setConfirm(null)}
      />
    </SettingsCard>
  );
}

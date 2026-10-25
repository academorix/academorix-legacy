import type { StaffInviteView } from "@academorix/api";
import {
  useAdminStructure,
  useCreateStaffInvite,
  useRevokeStaffInvite,
  useStaffInvites,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Button } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform/notify";
import { useI18n } from "@/lib/i18n";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { SettingsCard, SettingsRow, SettingsRows } from "../settings/kit";

/*
 * Open staff invites on People › Staff / Coaches (CON-042): an invitee has no staff record until
 * they accept, so the list alone said "No staff yet" while an invite sat unseen in Settings.
 * Resend = a fresh link: the link itself is stored only as a hash, so the open invite is revoked
 * and the same person invited again (same role and teams).
 */
export function PendingInvites({ coaches = false }: { coaches?: boolean }) {
  const { t, formatLocale } = useI18n();
  const invites = useStaffInvites();
  const structure = useAdminStructure();
  const revoke = useRevokeStaffInvite();
  const create = useCreateStaffInvite();
  const [confirm, setConfirm] = useState<StaffInviteView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const date = new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium" });
  const pending = (invites.data?.invites ?? []).filter((i) => i.status === "pending" && (!coaches || i.role !== "front_desk"));
  const canInvite = invites.data?.canInvite ?? false;
  if (!pending.length) return null;

  // An invite's nodes are scope ids; only team scopes become `teamIds` (the academy root = none).
  const teamOfScope = new Map(
    (structure.data?.organizations ?? []).flatMap((o) =>
      o.branches.flatMap((b) => b.teams.map((x) => [x.team.scopeId, x.team.id] as const)),
    ),
  );

  async function resend(i: StaffInviteView) {
    setBusy(i.id);
    try {
      await revoke.mutateAsync({ inviteId: i.id });
      const teamIds = i.scopeIds.flatMap((s) => teamOfScope.get(s) ?? []) as Id<"team">[];
      await create.mutateAsync({
        email: i.email,
        name: i.name,
        role: i.role,
        ...(teamIds.length ? { teamIds } : {}),
      });
      notify.success(t("console.users.invite.resent", { email: i.email }));
    } catch (e) {
      notify.apiError(e);
    } finally {
      setBusy(null);
    }
  }

  return (
    <SettingsCard flush title={t("console.staff.pending.title", { count: pending.length })}>
      <SettingsRows>
        {pending.map((i) => (
          <SettingsRow
            key={i.id}
            description={t("console.users.invite.row", {
              email: i.email,
              role: t.dynamic(`console.onb.staff.role.${i.role}`, i.role),
              date: date.format(new Date(i.expiresAt)),
            })}
            label={i.name || i.email}
            trailing={
              canInvite ? (
                <span className="flex gap-1">
                  <Button
                    aria-label={t("console.users.invite.resendLabel", { name: i.name || i.email })}
                    isPending={busy === i.id}
                    size="sm"
                    variant="secondary"
                    onPress={() => void resend(i)}
                  >
                    {t("console.users.invite.resend")}
                  </Button>
                  <Button
                    aria-label={t("console.users.invite.revokeLabel", { name: i.name || i.email })}
                    isDisabled={busy === i.id}
                    size="sm"
                    variant="tertiary"
                    onPress={() => setConfirm(i)}
                  >
                    {t("console.users.invite.revoke")}
                  </Button>
                </span>
              ) : null
            }
          />
        ))}
      </SettingsRows>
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

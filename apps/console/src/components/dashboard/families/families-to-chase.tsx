import { PageState } from "@/components/platform/page-states";
import {
  useConfirmFamilyInviteOnPaper,
  useFamiliesToChase,
  useResendFamilyInvite,
  useRevokeFamilyInvite,
} from "@academorix/api/react";
import type { FamilyInviteView } from "@academorix/api";
import { roleCan } from "@academorix/iam";
import { Button } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform/notify";
import { useConsoleSession } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { ReasonDialog } from "../reason-dialog";
import { Panel } from "../ui";

/*
 * "Families to chase" (TASKLIST 4.6): guardian invites still open after two days, or expired.
 * Per row: resend (new link, new 7 days), revoke, or confirm on paper (the guardian signed at the
 * desk; a reason is required). Hidden for roles without `guardians.manage` — the server scopes
 * the list and re-checks every write.
 */
export function FamiliesToChase() {
  const role = useConsoleSession().me?.consoleRole ?? null;
  const allowed = roleCan(role, "guardians.manage");
  const { t } = useI18n();
  const q = useFamiliesToChase(allowed);
  const resend = useResendFamilyInvite();
  const revoke = useRevokeFamilyInvite();
  const paper = useConfirmFamilyInviteOnPaper();
  const [paperFor, setPaperFor] = useState<FamilyInviteView | null>(null);
  const [resendFor, setResendFor] = useState<FamilyInviteView | null>(null);

  if (!allowed) return null;
  // Nothing to chase is the good state: no empty panel on the home page.
  if (q.data && q.data.invites.length === 0) return null;

  const run = (p: Promise<unknown>, done: string) =>
    p.then(() => notify.success(done)).catch((e: unknown) => notify.apiError(e));

  return (
    <Panel
      bodyClassName="pb-2"
      description={t("console.families.chase.description")}
      title={t("console.families.chase.title")}
    >
      <PageState error={q.error} isPending={!q.data} onRetry={() => void q.refetch()} rows={3}>
        {q.data ? (
          <ul className="divide-y divide-separator">
            {q.data.invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{i.guardianName}</span>
                  <span className="type-small block truncate text-muted">
                    {i.athleteNames.join(", ")} ·{" "}
                    {t(
                      i.status === "expired"
                        ? "console.families.chase.expired"
                        : "console.families.chase.waiting",
                    )}
                  </span>
                </span>
                <span className="flex shrink-0 gap-1">
                  <Button
                    isDisabled={resend.isPending}
                    onPress={() => setResendFor(i)}
                    size="sm"
                    variant="secondary"
                  >
                    {t("console.families.chase.resend")}
                  </Button>
                  <Button onPress={() => setPaperFor(i)} size="sm" variant="ghost">
                    {t("console.families.chase.paper")}
                  </Button>
                  <Button
                    isDisabled={revoke.isPending}
                    onPress={() =>
                      void run(
                        revoke.mutateAsync({ id: i.id }),
                        t("console.families.chase.revoked", { name: i.guardianName }),
                      )
                    }
                    size="sm"
                    variant="ghost"
                  >
                    {t("console.families.chase.revoke")}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </PageState>
      <ConfirmDialog
        isOpen={resendFor !== null}
        spec={
          resendFor
            ? {
                title: t("console.academy.r181.invite.resendTitle"),
                body: t("console.academy.r181.invite.resendBody", {
                  count: 1,
                  name: resendFor.guardianName,
                  email: resendFor.guardianEmail,
                  athletes: resendFor.athleteNames.join(", "),
                }),
                tone: "default",
                confirmLabel: t("console.families.chase.resend"),
              }
            : null
        }
        onConfirm={async () => {
          if (!resendFor) return;
          await run(
            resend.mutateAsync({ id: resendFor.id }),
            t("console.families.chase.resent", { name: resendFor.guardianName }),
          );
        }}
        onOpenChange={(open) => {
          if (!open) setResendFor(null);
        }}
      />
      <ReasonDialog
        body={t("console.families.chase.paperBody", { name: paperFor?.guardianName ?? "" })}
        confirmLabel={t("console.families.chase.paperConfirm")}
        isOpen={paperFor !== null}
        onConfirm={async (reason) => {
          if (!paperFor) return;
          await paper.mutateAsync({ id: paperFor.id, reason });
          notify.success(t("console.families.chase.paperDone", { name: paperFor.guardianName }));
        }}
        onOpenChange={(open) => {
          if (!open) setPaperFor(null);
        }}
        reasonLabel={t("console.families.chase.paperReason")}
        title={t("console.families.chase.paperTitle")}
        tone="default"
      />
    </Panel>
  );
}

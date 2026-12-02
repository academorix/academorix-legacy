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
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n } from "@/components/i18n/i18n";

import { ConfirmDialog } from "../crud";
import { ReasonDialog } from "../reason-dialog";
import { familiesToChaseRead, type FirstRunCard } from "../studio/first-run-model";
import { Panel } from "../ui";

/*
 * "Families to chase" (TASKLIST 4.6): guardian invites still open after two days, or expired.
 * Per row: resend (new link, new 7 days), revoke, or confirm on paper (the guardian signed at the
 * desk; a reason is required). Hidden for roles without `guardians.manage` — the server scopes
 * the list and re-checks every write.
 *
 * On a dashboard it is a first-run card (`useFamiliesToChaseCard`): there only when the list has
 * answered with someone to chase (or failed, to say so), decided before the body paints, so the
 * panel never shows a skeleton that then collapses and never pops in after the page painted.
 */
export function useFamiliesToChaseCard(): FirstRunCard {
  const allowed = useChaseAllowed();
  const q = useFamiliesToChase(allowed);
  return {
    id: "families-to-chase",
    read: familiesToChaseRead({ allowed, invites: q.data?.invites.length, failed: q.isError }),
    render: () => <FamiliesToChase />,
  };
}

const useChaseAllowed = () =>
  roleCan(useConsoleSession().me?.consoleRole ?? null, "guardians.manage");

function FamiliesToChase() {
  const allowed = useChaseAllowed();
  const { t } = useI18n();
  const q = useFamiliesToChase(allowed);
  const resend = useResendFamilyInvite();
  const revoke = useRevokeFamilyInvite();
  const paper = useConfirmFamilyInviteOnPaper();
  const [paperFor, setPaperFor] = useState<FamilyInviteView | null>(null);
  const [resendFor, setResendFor] = useState<FamilyInviteView | null>(null);

  if (!allowed) return null;
  // Nothing (left) to chase is the good state: no empty panel on the home page. Painted only once
  // the list answered with rows, so it leaves only when the last row goes (revoked, or confirmed
  // on paper), never as a skeleton that collapses.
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

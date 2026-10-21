import { useTenant } from "@academorix/tenancy";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";

import { ConfirmDialog } from "@/components/dashboard/crud";
import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { hintSwitchTarget, withoutWorkspaceHint } from "./workspace-hint";
import { markWorkspaceActive } from "./workspace-directory";

/**
 * Spec 054 B7: honours `?workspace=<slug>` for a signed-in session. The param is dropped once
 * read; a member of that academy is asked "Switch to <academy>?" and stays on the same path,
 * anyone else just stays in the current academy (rules in `workspace-hint.ts`).
 */
export function useWorkspaceHintSwitch() {
  const [params, setParams] = useSearchParams();
  const hint = params.get("workspace");
  const { status, tenant, memberships, switchTenant } = useTenant();
  const [target, setTarget] = useState<{ id: string; slug: string; name: string } | null>(null);

  useEffect(() => {
    if (hint === null || status !== "ready") return;
    setTarget(hintSwitchTarget(hint, memberships, tenant?.id ?? null));
    setParams((p) => withoutWorkspaceHint(p.toString()), { replace: true });
  }, [hint, status, memberships, tenant, setParams]);

  const confirm = async () => {
    if (!target) return;
    try {
      await switchTenant(target.id);
      markWorkspaceActive(target.slug);
    } catch (e) {
      notify.apiError(e);
    }
  };
  return { target, current: tenant?.name ?? "", confirm, dismiss: () => setTarget(null) };
}

/** Mounted once in the signed-in shell. */
export function WorkspaceHintSwitch() {
  const t = useT();
  const { target, current, confirm, dismiss } = useWorkspaceHintSwitch();
  return (
    <ConfirmDialog
      isOpen={target !== null}
      spec={
        target && {
          title: t("console.workspace.hintSwitch.title", { name: target.name }),
          body: t("console.workspace.hintSwitch.body", { name: target.name, current }),
          confirmLabel: t("console.workspace.hintSwitch.confirm"),
          tone: "default",
        }
      }
      onConfirm={confirm}
      onOpenChange={(open) => !open && dismiss()}
    />
  );
}

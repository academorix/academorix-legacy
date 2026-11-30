import { useTenant } from "@academorix/tenancy";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";

import { ConfirmDialog } from "@/components/dashboard/crud";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import {
  WORKSPACE_HINT,
  hintSwitchTarget,
  withoutWorkspaceHint,
} from "../../functions/workspace-hint.function";
import { markWorkspaceActive } from "../../functions/workspace-directory.function";

/**
 * Spec 054 B7: honours `?workspace=<slug>` for a signed-in session. A member of that academy is
 * asked "Switch to <academy>?" and stays on the same path; anyone else just stays in the current
 * academy (rules in `workspace-hint.ts`). The param stays in the URL until the offer is answered,
 * so the page's record link (`?refund=`, `?invoice=` …) is judged against the academy chosen,
 * not reported "not found" in the old one; otherwise it is dropped as soon as it is read.
 */
export function useWorkspaceHintSwitch() {
  const [params, setParams] = useSearchParams();
  const hint = params.get(WORKSPACE_HINT);
  const { status, tenant, memberships, switchTenant } = useTenant();
  const [target, setTarget] = useState<{ id: string; slug: string; name: string } | null>(null);

  useEffect(() => {
    if (hint === null || status !== "ready") return;
    const next = hintSwitchTarget(hint, memberships, tenant?.id ?? null);
    // oxlint-disable-next-line react/set-state-in-effect -- decided with the address rewrite below, a navigation render must not do
    setTarget(next);
    if (!next) setParams((p) => withoutWorkspaceHint(p.toString()), { replace: true });
  }, [hint, status, memberships, tenant, setParams]);

  const dismiss = () => {
    setTarget(null);
    setParams((p) => withoutWorkspaceHint(p.toString()), { replace: true });
  };

  const confirm = async () => {
    if (!target) return;
    try {
      await switchTenant(target.id);
      markWorkspaceActive(target.slug);
    } catch (e) {
      notify.apiError(e);
    }
  };
  return { target, current: tenant?.name ?? "", confirm, dismiss };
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

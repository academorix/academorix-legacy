import { newIdempotencyKey } from "@academorix/api";
import {
  useChangeWorkspaceSlug,
  useCustomDomains,
  useWorkspaceSlugAvailability,
} from "@academorix/api/react";
import { normalizeWorkspaceSlug, workspaceSlugProblem } from "@academorix/domain";
import { Button, Description, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { CopyValue, notify } from "@/components/platform";
import { SlugStatus, useDebounced } from "@/components/signup/academy-step";
import { useI18n } from "@/lib/i18n";
import { currentWorkspaceHint, workspaceAddress, workspaceFromHost } from "@/lib/workspace-host";

import { ConfirmDialog } from "../crud/confirm-dialog";

/*
 * Settings → Domains → Workspace address (launch feedback #28, ADR 0014 §2): the academy's own
 * address from sign-up on, and — for owners / admins (the server's `canManage`) — changing it.
 * The old address keeps sending people to the new one for 90 days and stays reserved meanwhile;
 * the API checks format, reserved words and availability again on save.
 */
export function WorkspaceAddressBody({ slug }: { slug: string | null }) {
  const { t } = useI18n();
  const canManage = useCustomDomains().data?.canManage ?? false;
  const change = useChangeWorkspaceSlug();
  const [draft, setDraft] = useState("");
  const [idem, setIdem] = useState(newIdempotencyKey);
  const [confirming, setConfirming] = useState(false);
  const next = normalizeWorkspaceSlug(draft);
  const debounced = useDebounced(next, 350);
  const checkable = debounced.length > 0 && debounced !== slug && !workspaceSlugProblem(debounced);
  const availability = useWorkspaceSlugAvailability(debounced, checkable);
  const settled = debounced === next;
  const problem = next ? workspaceSlugProblem(next) : null;

  if (!slug) return <p className="type-small px-4 py-3 text-muted">—</p>;
  const address = workspaceAddress(slug);

  const save = async () => {
    try {
      const r = await change.mutateAsync({ slug: next, idempotencyKey: idem });
      setDraft("");
      setIdem(newIdempotencyKey());
      notify.success(
        t("console.settings.domains.slug.changed", { address: workspaceAddress(r.slug).label }),
      );
      // On the old address (its host or `?workspace=`), carry on at the new one.
      const onOld =
        workspaceFromHost(window.location.host) === slug || currentWorkspaceHint() === slug;
      if (onOld && r.slug !== slug) {
        const to = new URL(workspaceAddress(r.slug).url);
        window.location.assign(`${to.origin}${window.location.pathname}${to.search}`);
      }
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <div className="divide-y divide-separator">
      <div className="px-4 py-4 sm:px-5">
        <CopyValue label={t("console.settings.specs.domains.address")} value={address.label} />
      </div>
      {canManage ? (
        <form
          className="grid gap-3 px-4 py-4 sm:grid-cols-[1fr_auto] sm:items-start sm:px-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (next && next !== slug && !problem) setConfirming(true);
          }}
        >
          <div className="space-y-1">
            <TextField isInvalid={problem !== null} value={draft} onChange={(v) => setDraft(v)}>
              <Label>{t("console.settings.domains.slug.label")}</Label>
              <Input dir="ltr" autoCapitalize="none" autoCorrect="off" placeholder={slug} />
              <Description>{t("console.settings.domains.slug.help")}</Description>
            </TextField>
            {next && next !== slug ? (
              <SlugStatus
                availability={settled && checkable ? (availability.data ?? null) : null}
                checking={!problem && (!settled || availability.isFetching)}
                failed={settled && checkable && availability.isError}
                onUse={(s) => setDraft(s)}
              />
            ) : null}
            {problem ? (
              <p className="type-small text-danger" role="alert">
                {problem === "reserved"
                  ? t("console.signup.slug.reserved")
                  : t("console.signup.slug.invalid")}
              </p>
            ) : null}
          </div>
          <Button
            className="sm:mt-6"
            isDisabled={!next || next === slug || problem !== null}
            isPending={change.isPending}
            type="submit"
            variant="secondary"
          >
            {t("console.settings.domains.slug.change")}
          </Button>
        </form>
      ) : null}
      <ConfirmDialog
        isOpen={confirming}
        spec={
          confirming
            ? {
                title: t("console.settings.domains.slug.confirmTitle", {
                  address: workspaceAddress(next).label,
                }),
                body: t("console.settings.domains.slug.confirmBody", { old: address.label }),
                confirmLabel: t("console.settings.domains.slug.change"),
              }
            : null
        }
        onConfirm={save}
        onOpenChange={(open) => !open && setConfirming(false)}
      />
    </div>
  );
}

import { isApiError } from "@academorix/api";
import { useChangeWorkspaceSlug, useCustomDomains } from "@academorix/api/react";
import { normalizeWorkspaceSlug, workspaceSlugProblem } from "@academorix/domain";
import { Button, Description, FieldError, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform";
import { useI18n } from "@/lib/i18n";
import { workspaceHost } from "@/lib/workspace-host";

import { ConfirmDialog } from "../crud/confirm-dialog";

/*
 * Settings → Domains → Workspace address (ADR 0014 §2, row 20.37): the academy's
 * `<slug>.academorix.com`, and for owners / admins (`settings.tenant.edit` — the server's
 * `canManage` on the domains list, same permission) a form to change it
 * (`PUT /tenancy/workspace-slug`). The old address keeps redirecting for 90 days and nobody else
 * can take it meanwhile. Same slug rules as sign-up; the server re-checks them and uniqueness.
 */

export function WorkspaceAddressBody({ slug }: { slug: string | null }) {
  const { t, formatLocale } = useI18n();
  const canManage = useCustomDomains().data?.canManage === true;
  const change = useChangeWorkspaceSlug();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const host = slug ? workspaceHost(slug) : null;
  const next = normalizeWorkspaceSlug(draft);
  const problem = next ? workspaceSlugProblem(next) : null;
  const message = (p: string) =>
    p === "reserved"
      ? t("console.settings.workspaceAddress.reserved")
      : p === "taken"
        ? t("console.settings.workspaceAddress.taken")
        : t("console.settings.workspaceAddress.invalid");
  const shown = error ?? (problem ? message(problem) : null);

  const save = async () => {
    try {
      const r = await change.mutateAsync({ slug: next });
      const until = r.redirectUntil
        ? new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium" }).format(
            new Date(r.redirectUntil),
          )
        : "";
      notify.success(
        t("console.settings.workspaceAddress.changed", {
          host: workspaceHost(r.slug) ?? r.slug,
          until,
        }),
      );
      setDraft("");
      // On the old address: go to the new one (the old host would 301 there anyway).
      const moved = workspaceHost(r.slug);
      if (moved && host && window.location.hostname === host)
        window.location.assign(`https://${moved}${window.location.pathname}`);
    } catch (e) {
      const field = isApiError(e) ? e.details.find((d) => d.field === "slug") : undefined;
      if (field) setError(message(field.message));
      else notify.apiError(e);
    }
  };

  return (
    <div className="space-y-4 px-4 py-4 sm:px-5">
      <div className="space-y-1">
        <p className="type-small text-muted">{t("console.settings.specs.domains.address")}</p>
        <p className="font-mono" dir="ltr">
          {host ?? "—"}
        </p>
      </div>
      {canManage && slug ? (
        <form
          className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-start"
          onSubmit={(e) => {
            e.preventDefault();
            if (next && !problem && next !== slug) setConfirming(true);
          }}
        >
          <TextField
            isInvalid={shown !== null}
            value={draft}
            onChange={(v) => {
              setDraft(v);
              setError(null);
            }}
          >
            <Label>{t("console.settings.workspaceAddress.newLabel")}</Label>
            <Input autoCapitalize="none" dir="ltr" placeholder={slug} spellCheck={false} />
            <Description>{t("console.settings.workspaceAddress.help")}</Description>
            <FieldError>{shown}</FieldError>
          </TextField>
          <Button
            className="sm:mt-6"
            isDisabled={!next || problem !== null || next === slug}
            isPending={change.isPending}
            type="submit"
            variant="secondary"
          >
            {t("console.settings.workspaceAddress.change")}
          </Button>
        </form>
      ) : null}
      <ConfirmDialog
        isOpen={confirming}
        spec={
          confirming
            ? {
                title: t("console.settings.workspaceAddress.confirmTitle", {
                  host: workspaceHost(next) ?? next,
                }),
                body: t("console.settings.workspaceAddress.confirmBody", { old: host ?? "" }),
                confirmLabel: t("console.settings.workspaceAddress.change"),
                tone: "default",
              }
            : null
        }
        onConfirm={save}
        onOpenChange={(open) => !open && setConfirming(false)}
      />
    </div>
  );
}

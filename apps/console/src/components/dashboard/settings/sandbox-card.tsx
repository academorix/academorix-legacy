import { useCopySandboxToLive, useCreateSandbox, useSandbox } from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";
import { Flask } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { EmptyState, LifecycleChip, notify } from "@/components/platform";
import { useI18n } from "@/lib/i18n";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { ErrorNote, RowsSkeleton } from "../ui";

/*
 * Settings → Academy profile → Sandbox (row 20.28): owners / admins create the academy's
 * sandbox (a separate academy in test mode: notifications reach staff only, no real money),
 * open it (payments run on Stripe test mode), and copy its branding, sports, level labels,
 * settings values, plans and price lists back to live — never people, invoices, payments,
 * subscriptions, secrets or uploaded files. Everything runs from the live academy; inside the sandbox the banner
 * leads back.
 */
export function SandboxBody() {
  const { t } = useI18n();
  const status = useSandbox();
  const create = useCreateSandbox();
  const copy = useCopySandboxToLive();
  const { switchTenant, switching } = useTenant();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);

  if (status.isPending)
    return (
      <div className="p-4">
        <RowsSkeleton label={t("console.sandbox.loading")} rows={1} />
      </div>
    );
  if (status.isError)
    return <ErrorNote error={status.error} onRetry={() => void status.refetch()} />;
  const s = status.data;
  if (s.isSandbox)
    return <p className="type-small px-4 py-3 text-muted">{t("console.sandbox.inSandbox")}</p>;
  if (!s.canManage)
    return <p className="type-small px-4 py-3 text-muted">{t("console.sandbox.ownersOnly")}</p>;

  const open = async (tenantId: string) => {
    try {
      await switchTenant(tenantId);
      void navigate("/", { replace: true });
    } catch (e) {
      notify.apiError(e);
    }
  };

  const createAndOpen = async () => {
    try {
      const created = await create.mutateAsync({});
      notify.success(t("console.sandbox.created"));
      await open(created.tenantId);
    } catch (e) {
      notify.apiError(e);
    }
  };

  const copyToLive = async () => {
    try {
      const r = await copy.mutateAsync({});
      if (r.skipped.includes("branding")) notify.warning(t("console.sandbox.copiedNoBranding"));
      else if (r.settingsCopied + r.plansCopied + r.packsCopied > 0)
        notify.success(
          t("console.sandbox.copiedSummary", {
            settings: r.settingsCopied,
            plans: r.plansCopied,
            packs: r.packsCopied,
            versions: r.priceVersionsCopied,
          }),
        );
      else notify.success(t("console.sandbox.copied"));
      setConfirm(false);
    } catch (e) {
      notify.apiError(e);
    }
  };

  const flask = <Flask aria-hidden className="size-6" />;
  if (!s.sandbox)
    return (
      <EmptyState
        action={
          <Button isPending={create.isPending} onPress={() => void createAndOpen()}>
            {t("console.sandbox.create")}
          </Button>
        }
        className="py-6"
        icon={flask}
        title={t("console.sandbox.none")}
        why={t("console.sandbox.noneWhy")}
      />
    );

  return (
    <section aria-label={s.sandbox.name} className="space-y-3 px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-medium">{s.sandbox.name}</span>
        <LifecycleChip label={t("console.sandbox.chip")} status="pending" />
      </div>
      <p className="type-small text-muted">{t("console.sandbox.helper")}</p>
      <div className="flex flex-wrap gap-2">
        <Button isPending={switching} size="sm" onPress={() => void open(s.sandbox!.tenantId)}>
          {t("console.sandbox.open")}
        </Button>
        <Button size="sm" variant="secondary" onPress={() => setConfirm(true)}>
          {t("console.sandbox.copy")}
        </Button>
      </div>
      <ConfirmDialog
        isOpen={confirm}
        spec={{
          title: t("console.sandbox.confirmTitle"),
          body: t("console.sandbox.confirmBody"),
          confirmLabel: t("console.sandbox.copy"),
          tone: "default",
        }}
        onConfirm={copyToLive}
        onOpenChange={setConfirm}
      />
    </section>
  );
}

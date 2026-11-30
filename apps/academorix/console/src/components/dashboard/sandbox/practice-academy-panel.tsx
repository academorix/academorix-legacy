import { useCopySandboxToLive, useCreateSandbox, useSandbox } from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";
import { ArrowUpFromLine, Flask } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useMemo } from "react";
import { useNavigate } from "react-router";

import { EmptyState, LifecycleChip, notify } from "@/components/platform";
import {
  ActionButton,
  placeActions,
  useActionRunner,
  type ActionDef,
} from "@/components/platform/actions";
import { useI18n } from "@/components/i18n/i18n";

import { ErrorNote, RowsSkeleton } from "../ui";
import { COPY_NEVER, COPY_PARTS } from "./practice-model";

/*
 * The practice academy page (R1-46): create it, see its status, open it, and copy it to live.
 * Reset and delete are listed as not available: the server has no call for either. Copy to live
 * reaches the live academy's branding, plans and price lists that families see, so it asks first
 * (cost "people"); it is one request, so progress is the action's working state, and the result
 * names what was copied and what was left out. No pick, diff or undo: the server has none.
 */
export function PracticeAcademyPanel() {
  const { t } = useI18n();
  const status = useSandbox();
  const create = useCreateSandbox();
  const copy = useCopySandboxToLive();
  const { switchTenant, switching } = useTenant();
  const navigate = useNavigate();
  const runner = useActionRunner();

  const open = async (tenantId: string) => {
    try {
      await switchTenant(tenantId);
      void navigate("/", { replace: true });
    } catch (e) {
      notify.apiError(e);
    }
  };

  const defs = useMemo<ActionDef<undefined>[]>(
    () => [
      {
        id: "sandbox.copyToLive",
        label: t("console.sandbox.copy"),
        icon: <ArrowUpFromLine aria-hidden className="size-4" />,
        needs: "nothing",
        cost: "people",
        confirm: () => ({
          title: t("console.sandbox.confirmTitle"),
          body: t("console.sandbox.confirmBody"),
          confirmLabel: t("console.sandbox.copy"),
          tone: "default",
        }),
        run: async () => {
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
          return r;
        },
      },
    ],
    [copy, t],
  );

  if (status.isPending) return <RowsSkeleton label={t("console.sandbox.loading")} rows={3} />;
  if (status.isError)
    return <ErrorNote error={status.error} onRetry={() => void status.refetch()} />;
  const s = status.data;
  if (s.isSandbox)
    return (
      <EmptyState
        action={
          s.live ? (
            <Button
              isPending={switching}
              variant="secondary"
              onPress={() => void open(s.live!.tenantId)}
            >
              {t("console.sandbox.banner.goLive")}
            </Button>
          ) : null
        }
        icon={<Flask aria-hidden className="size-6" />}
        title={t("console.practice.inside.title")}
        why={t("console.sandbox.inSandbox")}
      />
    );
  if (!s.canManage)
    return (
      <EmptyState
        icon={<Flask aria-hidden className="size-6" />}
        title={t("console.sandbox.title")}
        why={t("console.sandbox.ownersOnly")}
      />
    );
  if (!s.sandbox)
    return (
      <EmptyState
        action={
          <Button
            isPending={create.isPending}
            onPress={() =>
              void create
                .mutateAsync({})
                .then((c) => {
                  notify.success(t("console.sandbox.created"));
                  return open(c.tenantId);
                })
                .catch((e: unknown) => notify.apiError(e))
            }
          >
            {t("console.sandbox.create")}
          </Button>
        }
        icon={<Flask aria-hidden className="size-6" />}
        title={t("console.sandbox.none")}
        why={t("console.sandbox.noneWhy")}
      />
    );

  const sandbox = s.sandbox;
  const [copyAction] = placeActions(defs, "page");

  return (
    <div className="space-y-4" data-testid="practice-academy">
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="type-h4 min-w-0 flex-1 truncate">{sandbox.name}</h2>
          <LifecycleChip label={t("console.sandbox.chip")} status="pending" />
        </div>
        <p className="type-small text-muted">{t("console.sandbox.helper")}</p>
        <div className="flex flex-wrap gap-2">
          <Button isPending={switching} onPress={() => void open(sandbox.tenantId)}>
            {t("console.sandbox.open")}
          </Button>
        </div>
        <dl className="divide-y divide-separator rounded-control border border-separator">
          {(["reset", "delete"] as const).map((k) => (
            <div key={k} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <dt className="min-w-0 flex-1 font-medium">{t(`console.practice.${k}.label`)}</dt>
              <dd className="type-small text-muted">{t(`console.practice.${k}.unavailable`)}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card className="space-y-3 p-4">
        <h2 className="type-h4">{t("console.practice.copy.title")}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <section aria-labelledby="copy-takes">
            <h3 className="type-small font-semibold" id="copy-takes">
              {t("console.practice.copy.takes")}
            </h3>
            <ul className="type-small mt-1 list-disc ps-5 text-muted">
              {COPY_PARTS.map((p) => (
                <li key={p}>{t(`console.practice.part.${p}`)}</li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="copy-never">
            <h3 className="type-small font-semibold" id="copy-never">
              {t("console.practice.copy.never")}
            </h3>
            <ul className="type-small mt-1 list-disc ps-5 text-muted">
              {COPY_NEVER.map((p) => (
                <li key={p}>{t(`console.practice.never.${p}`)}</li>
              ))}
            </ul>
          </section>
        </div>
        <div>
          {copyAction ? (
            <ActionButton placed={copyAction} runner={runner} spot="page" variant="primary" />
          ) : null}
        </div>
        {runner.host}
      </Card>
    </div>
  );
}

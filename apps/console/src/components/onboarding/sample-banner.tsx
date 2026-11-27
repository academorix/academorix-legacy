import { useTrack } from "@academorix/analytics/react";
import { isApiError } from "@academorix/api";
import { useBackgroundJobs, useRemoveSampleData, useSampleData } from "@academorix/api/react";
import { roleCan } from "@academorix/iam";
import { Flask } from "@gravity-ui/icons";
import { AlertDialog, Button } from "@heroui/react";
import { useState } from "react";

import { useConsoleSession } from "@/lib/console-session";
import { JobProgress } from "@/components/dashboard/notifications/running-jobs";
import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import type { StripRead } from "@/components/platform/shell/strip-model";
import {
  StripHold,
  StripWords,
  useStripShape,
  type BannerRead,
} from "@/components/platform/shell/strip-pending";
import { useI18n } from "@/lib/i18n";

/*
 * "You're looking at sample data" (spec 045 criterion 11.4): shown on every console screen to
 * every member while the academy has loaded sample data. Owners / admins get the one-click
 * "Remove sample data" (11.5), confirmed, audited by the service. While a load runs in the
 * background (rows 20.3 / 20.14) it says so, with the starter's progress when it is theirs. A banner
 * of the app strip's one slot (`platform/shell/strip-model.ts`).
 */
/** The app strip's read (`platform/shell/strip-model.ts`): sample data loading or loaded. */
export function useSampleStripRead(): StripRead {
  const { me } = useConsoleSession();
  const sample = useSampleData(Boolean(me));
  const status = sample.data?.status;
  return {
    settled: !me || sample.status !== "pending",
    show: status === "loading" || status === "loaded",
  };
}

/** In the app strip's slot (`slotted`) it keeps its box from the first paint (`strip-pending.tsx`). */
export function SampleBanner({ slotted = false }: { slotted?: boolean }) {
  const { t } = useI18n();
  const { me } = useConsoleSession();
  const sample = useSampleData(Boolean(me));
  const remove = useRemoveSampleData();
  const track = useTrack();
  const [open, setOpen] = useState(false);
  const canRemove = roleCan(me?.consoleRole ?? null, "settings.tenant.edit");
  const s = sample.data;
  const loading = s?.status === "loading";
  const jobs = useBackgroundJobs(loading);
  const read: BannerRead =
    me && sample.status === "pending"
      ? "pending"
      : loading || s?.status === "loaded"
        ? "show"
        : "hide";
  const shape = useStripShape(slotted, read);
  if (shape === "pending" || shape === "kept")
    return (
      <StripHold shape={shape}>
        <Notice
          actions={
            canRemove ? (
              <Button size="sm" variant="secondary">
                {t("console.onb.banner.remove")}
              </Button>
            ) : null
          }
          icon={Flask}
          kind="warning"
          layout="banner"
        >
          <StripWords>
            <span className="font-medium">{t("console.onb.banner.text")}</span>
          </StripWords>
        </Notice>
      </StripHold>
    );
  if (loading) {
    const job = jobs.data?.items.find((j) => j.kind === "sample_data" && j.status === "running");
    return (
      <Notice
        actions={
          job ? (
            <div className="w-full sm:w-64">
              <JobProgress job={job} />
            </div>
          ) : null
        }
        data-testid="sample-banner-loading"
        icon={Flask}
        kind="info"
        layout="banner"
      >
        <span className="font-medium">{t("console.onb.banner.loading")}</span>
      </Notice>
    );
  }
  if (!s || s.status !== "loaded") return null;

  async function confirm() {
    try {
      await remove.mutateAsync({});
      track("onboarding_sample", { action: "remove", size: s?.size ?? "none" });
      notify.success(t("console.onb.banner.removed"));
      setOpen(false);
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.onb.error"));
    }
  }

  return (
    <Notice
      actions={
        canRemove ? (
          <Button size="sm" variant="secondary" onPress={() => setOpen(true)}>
            {t("console.onb.banner.remove")}
          </Button>
        ) : null
      }
      data-testid="sample-banner"
      icon={Flask}
      kind="warning"
      layout="banner"
    >
      <span className="font-medium">{t("console.onb.banner.text")}</span>
      {canRemove ? (
        <AlertDialog.Backdrop isOpen={open} onOpenChange={setOpen}>
          <AlertDialog.Container>
            <AlertDialog.Dialog className="sm:max-w-[420px]">
              <AlertDialog.Header>
                <AlertDialog.Icon status="danger" />
                <AlertDialog.Heading>{t("console.onb.banner.confirmTitle")}</AlertDialog.Heading>
              </AlertDialog.Header>
              <AlertDialog.Body>
                <p className="type-small text-muted">{t("console.onb.banner.confirmBody")}</p>
              </AlertDialog.Body>
              <AlertDialog.Footer>
                <Button slot="close" variant="tertiary">
                  {t("console.onb.banner.cancel")}
                </Button>
                <Button
                  isPending={remove.isPending}
                  variant="danger"
                  onPress={() => void confirm()}
                >
                  {t("console.onb.banner.remove")}
                </Button>
              </AlertDialog.Footer>
            </AlertDialog.Dialog>
          </AlertDialog.Container>
        </AlertDialog.Backdrop>
      ) : null}
    </Notice>
  );
}

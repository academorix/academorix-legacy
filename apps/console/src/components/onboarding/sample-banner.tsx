import { useTrack } from "@academorix/analytics/react";
import { isApiError } from "@academorix/api";
import { useBackgroundJobs, useRemoveSampleData, useSampleData } from "@academorix/api/react";
import type { BackgroundJob } from "@academorix/domain";
import { roleCan } from "@academorix/iam";
import { Flask } from "@gravity-ui/icons";
import { AlertDialog, Button } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { useConsoleSession } from "@/components/console-session/console-session";
import { JobProgress, JobProgressHold } from "@/components/dashboard/notifications/running-jobs";
import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import {
  stripVariantOf,
  type StripRead,
  type StripVariant,
} from "@/components/platform/shell/strip-model";
import {
  StripHold,
  StripWords,
  useStripShape,
  type BannerRead,
} from "@/components/platform/shell/strip-pending";
import { useI18n } from "@/components/i18n/i18n";

/*
 * "You're looking at sample data" (spec 045 criterion 11.4): shown on every console screen to
 * every member while the academy has loaded sample data. Owners / admins get the one-click
 * "Remove sample data" (11.5), confirmed, audited by the service. While a load runs in the
 * background (rows 20.3 / 20.14) it says so, with the starter's progress when it is theirs. A banner
 * of the app strip's one slot (`platform/shell/strip-model.ts`).
 */
/** The person's own running sample-data job, if the jobs read has one. */
function runningSampleJob(items: readonly BackgroundJob[] | undefined): BackgroundJob | undefined {
  return items?.find((j) => j.kind === "sample_data" && j.status === "running");
}

/**
 * The app strip's read (`platform/shell/strip-model.ts`): sample data loading or loaded, and its
 * look. While a load runs the read waits for the jobs read too, so the look (with or without the
 * person's progress row) is decided with the strip, never added after paint.
 */
export function useSampleStripRead(): StripRead {
  const { me } = useConsoleSession();
  const sample = useSampleData(Boolean(me));
  const status = sample.data?.status;
  const loading = status === "loading";
  const jobs = useBackgroundJobs(loading);
  const settled = !me || (sample.status !== "pending" && (!loading || jobs.status !== "pending"));
  if (loading)
    return {
      settled,
      show: true,
      variant: runningSampleJob(jobs.data?.items) ? "loadingJob" : "loading",
    };
  return status === "loaded"
    ? { settled, show: true, variant: "loaded" }
    : { settled, show: false };
}

/**
 * In the app strip's slot (`slotted`) it keeps its box from the first paint (`strip-pending.tsx`),
 * in the kept look (`variant`): loaded (warning, Remove) or loading (info), with the progress row
 * held when the load is the person's.
 */
export function SampleBanner({
  slotted = false,
  variant = null,
}: {
  slotted?: boolean;
  variant?: StripVariant | null;
}) {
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
  const look = stripVariantOf("sample", variant);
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
        {look === "loading" || look === "loadingJob" ? (
          <SampleLoadingNotice
            row={
              look === "loadingJob" ? (
                <JobProgressHold label={loadingLabel(t)} shape="pending" />
              ) : null
            }
            words
          />
        ) : (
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
        )}
      </StripHold>
    );
  if (loading) {
    const job = runningSampleJob(jobs.data?.items);
    // In the slot with a kept progress row: the row keeps its box until the job read answers, and
    // stays (empty) when it answers with no job of the person's, so nothing below moves.
    const held = slotted && look === "loadingJob";
    const row = job ? (
      <JobProgress job={job} />
    ) : held ? (
      <JobProgressHold
        label={loadingLabel(t)}
        shape={jobs.status === "pending" ? "pending" : "kept"}
      />
    ) : null;
    return <SampleLoadingNotice live row={row} />;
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

const loadingLabel = (t: ReturnType<typeof useI18n>["t"]) => t("console.onb.banner.loading");

/**
 * The loading look: info, its line, and the progress row's box (`row`, the person's job or its
 * hold) on the end side. The loaded banner and its pending shape (`words`: the line under a
 * skeleton) both draw it, so the two never differ in frame or rows.
 */
function SampleLoadingNotice({
  row,
  words = false,
  live = false,
}: {
  row: ReactNode;
  words?: boolean;
  live?: boolean;
}) {
  const { t } = useI18n();
  const line = <span className="font-medium">{t("console.onb.banner.loading")}</span>;
  return (
    <Notice
      actions={row ? <div className="w-full sm:w-64">{row}</div> : null}
      data-testid={live ? "sample-banner-loading" : undefined}
      icon={Flask}
      kind="info"
      layout="banner"
    >
      {words ? <StripWords>{line}</StripWords> : line}
    </Notice>
  );
}

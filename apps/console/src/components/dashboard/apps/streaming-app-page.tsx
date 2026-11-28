import type { CommunityReadinessGap } from "@academorix/api";
import { useCommunityHome } from "@academorix/api/react";
import { ArrowLeft, CircleCheck, Clock, TriangleExclamation } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { Link } from "react-router";

import { useT } from "@/lib/i18n";

import { SettingsCard, SettingsPage, SettingsRow, SettingsRows } from "../settings/kit";
import { ErrorNote, FormSkeleton } from "../ui";
import { streamingState, type StreamingState } from "./streaming-model";

/*
 * Live streaming app page (R1-74). Read-only: the server has no connect / disconnect for video
 * (the provider is a platform secret behind `community.video.available`), so this page shows what
 * the app does, whether it is on for the academy, what is still missing and where to go live.
 */

export function StreamingAppPage() {
  const t = useT();
  const q = useCommunityHome();
  return (
    <SettingsPage
      editing="none"
      description={t("console.apps.streaming.description")}
      title={t("console.apps.streaming.title")}
    >
      <p className="type-small -mt-3">
        <Link
          className="inline-flex min-h-11 items-center gap-1 text-link underline-offset-4 hover:underline"
          to="/apps"
        >
          <ArrowLeft aria-hidden className="size-3.5 rtl:-scale-x-100" />{" "}
          {t("console.apps.streaming.back")}
        </Link>
      </p>
      {q.isError ? (
        <SettingsCard title={t("console.apps.streaming.title")}>
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </SettingsCard>
      ) : !q.data ? (
        <SettingsCard title={t("console.apps.streaming.title")}>
          <FormSkeleton label={t("console.apps.streaming.loading")} rows={4} />
        </SettingsCard>
      ) : (
        <Body
          livePaths={q.data.livePaths.length}
          paused={q.data.paused}
          state={streamingState(q.data)}
        />
      )}
    </SettingsPage>
  );
}

function StateChip({ state }: { state: StreamingState }) {
  const t = useT();
  if (state === "ready")
    return (
      <Chip color="success" size="sm" variant="soft">
        <CircleCheck aria-hidden className="size-3" />
        <Chip.Label>{t("console.apps.streaming.state.ready")}</Chip.Label>
      </Chip>
    );
  if (state === "paused")
    return (
      <Chip color="warning" size="sm" variant="soft">
        <TriangleExclamation aria-hidden className="size-3" />
        <Chip.Label>{t("console.apps.streaming.state.paused")}</Chip.Label>
      </Chip>
    );
  return (
    <Chip size="sm" variant="soft">
      <Clock aria-hidden className="size-3" />
      <Chip.Label>{t("console.apps.streaming.state.off")}</Chip.Label>
    </Chip>
  );
}

function Body({
  state,
  paused,
  livePaths,
}: {
  state: StreamingState;
  paused: readonly CommunityReadinessGap[];
  livePaths: number;
}) {
  const t = useT();
  return (
    <>
      <SettingsCard flush title={t("console.apps.streaming.status")}>
        <SettingsRows>
          <SettingsRow
            description={t(`console.apps.streaming.state.${state}.help`)}
            label={t("console.apps.streaming.status")}
            trailing={<StateChip state={state} />}
          />
          {paused.map((gap) => (
            <SettingsRow
              key={gap}
              label={t(`console.apps.streaming.gap.${gap}`)}
              trailing={
                <Chip color="warning" size="sm" variant="soft">
                  <Chip.Label>{t("console.apps.streaming.missing")}</Chip.Label>
                </Chip>
              }
            />
          ))}
          {state === "ready" ? (
            <SettingsRow
              label={t("console.apps.streaming.goLive")}
              to="/community"
              value={
                livePaths > 0
                  ? t("console.apps.streaming.canGoLive")
                  : t("console.apps.streaming.cannotGoLive")
              }
            />
          ) : null}
        </SettingsRows>
      </SettingsCard>
      <SettingsCard title={t("console.apps.streaming.how")}>
        <ul className="list-disc space-y-1.5 ps-5 type-small">
          <li>{t("console.apps.streaming.how1")}</li>
          <li>{t("console.apps.streaming.how2")}</li>
          <li>{t("console.apps.streaming.how3")}</li>
        </ul>
      </SettingsCard>
    </>
  );
}

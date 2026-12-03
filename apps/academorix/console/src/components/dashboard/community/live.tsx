import type { CommunityLive, CommunityLiveStart } from "@academorix/api";
import {
  useEndLiveSession,
  useLiveSession,
  useLiveSessions,
  useLivePreflight,
  useStartLiveSession,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Checkbox, Label, TextField, Input, Button } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";

import {
  CopyValue,
  ErrorState,
  LifecycleChip,
  Notice,
  errorSentence,
  notify,
  type Lifecycle,
} from "@/components/platform";
import { useT, useTn } from "@/components/i18n/i18n";

import { ConfirmDialog, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { formatDateTime } from "../format";
import { DrawerSection, OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { EnumCombobox } from "../pickers";
import { RowsSkeleton } from "../ui";
import { CommentsPanel } from "./comments";
import {
  AudienceLabel,
  useAudienceInfo,
  useCommunity,
  useCommunityOn,
  useReachableAudiences,
  type ReportTarget,
} from "./kit";
import { VideoPlayer } from "./media";
import { ReactionBar } from "./reactions";
import { ReportSheet } from "./report";

/*
 * Live: the academy's live sessions, scheduled sessions and replays. Going live is for the roles
 * the server names (`home.livePaths`): pick the audience, check how many athletes lack photo
 * consent, confirm the camera stays away from them, then paste the server address and stream key
 * into streaming software (for example OBS). The key is shown once and never stored or logged.
 * ACA-3163: a child counts as consented for live, clips and replays only with their family's
 * community video consent in force (`community_video`, never the coaching video answer); the tab
 * says so, and families are asked the first time they open community video on the phone.
 */

const STATE: Record<CommunityLive["state"], Lifecycle> = {
  live: "active",
  scheduled: "pending",
  ended: "archived",
};

export function LiveStateChip({ state }: { state: CommunityLive["state"] }) {
  const t = useT();
  return <LifecycleChip label={t(`console.community.live.state.${state}`)} status={STATE[state]} />;
}

export function LiveTab() {
  const t = useT();
  const tn = useTn();
  const { home } = useCommunity();
  const q = useLiveSessions(useCommunityOn());
  const [openId, setOpenId] = useState<Id<"communityLive"> | null>(null);
  const [going, setGoing] = useState(false);
  const resource = useResource<CommunityLive>({
    noun: t("console.community.live.noun"),
    plural: t("console.community.live.plural"),
    list: {
      data: q.data?.sessions,
      isPending: q.isPending,
      isError: q.isError,
      error: q.error,
      isFetching: q.isFetching,
      refetch: q.refetch,
    },
  });
  const columns = useMemo<readonly ResourceColumn<CommunityLive>[]>(
    () => [
      {
        id: "title",
        header: t("console.community.live.col.title"),
        isPrimary: true,
        value: (s) => s.title,
        cell: (s) => <bdi className="font-medium">{s.title}</bdi>,
      },
      {
        id: "state",
        header: t("console.community.moderation.col.state"),
        card: "status",
        value: (s) => s.state,
        cell: (s) => <LiveStateChip state={s.state} />,
      },
      {
        id: "audience",
        header: t("console.community.moderation.col.audience"),
        card: "field",
        value: (s) => s.audience.label,
      },
      {
        id: "startedBy",
        header: t("console.community.live.col.startedBy"),
        card: "subtitle",
        value: (s) => s.startedByName,
      },
      {
        id: "when",
        header: t("console.community.moderation.col.when"),
        value: (s) => s.startedAt ?? "",
        cell: (s) => (
          <span className="whitespace-nowrap">
            {s.startedAt ? formatDateTime(s.startedAt) : "—"}
          </span>
        ),
      },
      {
        id: "replay",
        header: t("console.community.live.col.replayUntil"),
        defaultHidden: true,
        value: (s) => s.replayUntil ?? "",
        cell: (s) => (s.replayUntil ? formatDateTime(s.replayUntil) : "—"),
      },
    ],
    [t],
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="type-small text-muted">
          {q.data && !q.data.video
            ? t("console.community.live.videoOff")
            : t("console.community.live.intro")}
        </p>
        {home.livePaths.length > 0 && q.data?.video ? (
          <Button size="sm" variant="secondary" onPress={() => setGoing(true)}>
            {t("console.community.live.goLive")}
          </Button>
        ) : null}
      </div>
      {q.data?.video ? (
        <p className="type-small text-muted">{tn("console.community.videoConsent.staffNotice")}</p>
      ) : null}
      <ResourceTable
        ariaLabel={t("console.community.tab.live")}
        columns={columns}
        csvFilename="community-live"
        empty={{
          title: t("console.community.live.emptyTitle"),
          description: t("console.community.live.emptyBody"),
          illustration: "empty-schedule",
        }}
        getRowId={(s) => s.id}
        initialSort={{ column: "when", direction: "descending" }}
        resource={resource}
        // No selection (ACA-1221): going live and replays are safeguarding (photo consent), one session at a time.
        selectable={false}
        onView={(s) => setOpenId(s.id)}
      />
      <OverlaySheet
        ariaLabel={t("console.community.live.goLive")}
        isOpen={going}
        size="md"
        onOpenChange={(o) => !o && setGoing(false)}
      >
        {going ? <GoLiveBody onClose={() => setGoing(false)} /> : null}
      </OverlaySheet>
      <OverlaySheet
        ariaLabel={t("console.community.live.title")}
        isOpen={openId !== null}
        size="lg"
        onOpenChange={(o) => !o && setOpenId(null)}
      >
        {openId ? <SessionBody id={openId} /> : null}
      </OverlaySheet>
    </div>
  );
}

function GoLiveBody({ onClose }: { onClose: () => void }) {
  const t = useT();
  const tn = useTn();
  const { home } = useCommunity();
  const info = useAudienceInfo();
  const start = useStartLiveSession();
  const pre = useLivePreflight();
  const reachable = useReachableAudiences(home.livePaths);
  const [path, setPath] = useState<string | null>(reachable[0] ?? null);
  const [title, setTitle] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [shown, setShown] = useState(false);
  // Held only in this component's state: closing the sheet drops it.
  const [started, setStarted] = useState<CommunityLiveStart | null>(null);

  const { mutate: check, reset } = pre;
  useEffect(() => {
    if (!path) return;
    reset();
    check({ scopePath: path });
  }, [path, check, reset]);

  const without = pre.data?.athletesWithoutConsent ?? null;
  const options = useMemo(
    () =>
      reachable.map((p) => {
        const a = info(p);
        return { id: p, label: a.name, ...(a.level ? { description: a.level } : {}) };
      }),
    [reachable, info],
  );
  const problem = !path
    ? t("console.community.compose.noAudience")
    : title.trim().length < 2
      ? t("console.community.live.titleRequired")
      : without === null
        ? t("console.community.live.checking")
        : without > 0 && !confirmed
          ? t("console.community.live.confirmRequired")
          : null;
  const id = "community-go-live";

  if (started)
    return (
      <ResourceDrawer
        hideCancel
        cancelLabel={t("console.community.done")}
        title={t("console.community.live.ingestTitle")}
      >
        <div className="space-y-4">
          <p className="type-small">{t("console.community.live.ingestGuide")}</p>
          {started.ingest ? (
            <>
              <CopyValue label={t("console.community.live.ingestUrl")} value={started.ingest.url} />
              <CopyValue
                label={t("console.community.live.streamKey")}
                value={started.ingest.streamKey}
              />
              <Notice kind="warning">{t("console.community.live.ingestOnce")}</Notice>
            </>
          ) : (
            <p className="type-small text-muted">{t("console.community.live.noIngest")}</p>
          )}
          <Button variant="primary" onPress={onClose}>
            {t("console.community.done")}
          </Button>
        </div>
      </ResourceDrawer>
    );

  return (
    <ResourceDrawer
      primary={{ label: t("console.community.live.start"), form: id, isPending: start.isPending }}
      subtitle={t("console.community.live.goLiveBody")}
      title={t("console.community.live.goLive")}
    >
      <OverlayForm
        id={id}
        isDirty={title.trim().length > 0 && !start.isPending}
        onSubmit={async () => {
          setShown(true);
          if (problem || !path) return;
          try {
            setStarted(
              await start.mutateAsync({
                scopePath: path,
                title: title.trim(),
                cameraExcludesConfirmed: confirmed,
              }),
            );
          } catch (e) {
            notify.danger(errorSentence(e));
          }
        }}
      >
        <div className="space-y-4">
          <EnumCombobox
            isRequired
            label={t("console.community.compose.audience")}
            options={options}
            value={path}
            onChange={(p) => {
              setPath(p);
              setConfirmed(false);
            }}
          />
          <TextField isRequired value={title} onChange={setTitle}>
            <Label>{t("console.community.live.titleLabel")}</Label>
            <Input maxLength={120} placeholder={t("console.community.live.titlePlaceholder")} />
          </TextField>
          {pre.isError ? (
            <ErrorState
              compact
              error={pre.error}
              onRetry={() => path && check({ scopePath: path })}
            />
          ) : null}
          {without !== null && without > 0 ? (
            <div className="space-y-3 rounded-surface border border-separator bg-surface p-3">
              <p className="font-medium">
                {t("console.community.live.noConsent", { count: without })}
              </p>
              <Checkbox isSelected={confirmed} onChange={setConfirmed}>
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <Label>{tn("console.community.live.confirmCamera")}</Label>
                </Checkbox.Content>
              </Checkbox>
            </div>
          ) : without === 0 ? (
            <p className="type-small text-muted">{t("console.community.live.allConsent")}</p>
          ) : null}
          {shown && problem ? (
            <p className="type-small text-danger" role="alert">
              {problem}
            </p>
          ) : null}
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}

function SessionBody({ id }: { id: Id<"communityLive"> }) {
  const t = useT();
  const q = useLiveSession(id, useCommunityOn());
  const end = useEndLiveSession();
  const [ending, setEnding] = useState(false);
  const [reporting, setReporting] = useState<ReportTarget | null>(null);
  const s = q.data;
  return (
    <ResourceDrawer
      meta={s ? <LiveStateChip state={s.state} /> : undefined}
      secondary={
        s?.canReport
          ? [
              {
                label: t("console.community.menu.report"),
                variant: "tertiary" as const,
                onPress: () =>
                  setReporting({ targetType: "live", targetId: s.id, analyticsTarget: "live" }),
              },
            ]
          : undefined
      }
      primary={
        s?.canEnd && s.state === "live"
          ? {
              label: t("console.community.live.end"),
              variant: "danger",
              isPending: end.isPending,
              onPress: () => setEnding(true),
            }
          : undefined
      }
      subtitle={
        s ? (
          <span>
            <AudienceLabel label={s.audience.label} path={s.audience.scopePath} /> ·{" "}
            {t("console.community.live.startedBy", { name: s.startedByName })}
          </span>
        ) : undefined
      }
      title={s?.title ?? t("console.community.live.title")}
    >
      <div className="space-y-5">
        {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
        {q.isPending ? <RowsSkeleton rows={5} /> : null}
        {s ? (
          <>
            {/* Paused for review: said to everyone, the safeguarding lead (who still gets the
                video to decide) included. */}
            {s.paused ? (
              <Notice
                data-testid="community-live-paused"
                kind="info"
                title={t("console.community.live.paused")}
              >
                {t("console.community.live.pausedBody")}
              </Notice>
            ) : null}
            {s.paused && !s.playback ? null : s.state === "ended" && !s.playback ? (
              <p className="type-small text-muted">{t("console.community.live.endedNote")}</p>
            ) : (
              <VideoPlayer label={s.title} url={s.playback?.url ?? null} />
            )}
            {s.startedAt || s.replayUntil ? (
              <p className="type-small text-muted">
                {s.startedAt ? formatDateTime(s.startedAt) : ""}
                {s.replayUntil
                  ? ` · ${t("console.community.live.replayUntil", { when: formatDateTime(s.replayUntil) })}`
                  : ""}
              </p>
            ) : null}
            <ReactionBar
              canReact={s.canComment}
              reactions={s.reactions}
              targetId={s.id}
              targetType="live"
            />
            <DrawerSection title={t("console.community.comments.title")}>
              <CommentsPanel
                canComment={s.canComment}
                blockedText={null}
                live={s.state === "live"}
                target={{ targetType: "live", targetId: s.id }}
              />
            </DrawerSection>
          </>
        ) : null}
      </div>
      <ConfirmDialog
        isOpen={ending}
        spec={{
          title: t("console.community.live.endTitle"),
          body: t("console.community.live.endBody"),
          confirmLabel: t("console.community.live.end"),
        }}
        onConfirm={() =>
          end
            .mutateAsync({ liveId: id })
            .then(() => notify.success(t("console.community.live.ended")))
            .catch((e: unknown) => notify.danger(errorSentence(e)))
        }
        onOpenChange={setEnding}
      />
      <ReportSheet target={reporting} onClose={() => setReporting(null)} />
    </ResourceDrawer>
  );
}

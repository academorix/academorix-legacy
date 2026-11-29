import type {
  OperatorLiveReleaseEntry,
  OperatorLiveReleaseSource,
  OperatorLiveReleaseSourceStatus,
  OperatorRelease,
} from "@academorix/api";
import {
  useOperatorLiveReleases,
  useOperatorReleases,
  useSetOperatorRelease,
} from "@academorix/api/react";
import { Button, Description, Input, Label, Skeleton, TextField } from "@heroui/react";
import { useState } from "react";

import { useI18n } from "@/components/i18n/i18n";
import {
  Facts,
  LoadError,
  Loading,
  PageHeader,
  ReasonDialog,
  RefreshAction,
  Section,
  SummaryTable,
} from "@/components/ui";

/*
 * Releases (ACA-505): each platform's release policy from config — below `minimumVersion` an app
 * shows a dismissible "update available" notice, below `forceUpdateBelow` it must update first.
 * Every operator can read it; changing it needs roster `releases` and a reason (operator trail).
 *
 * "Live now" (ACA-2433): under each policy, what is actually live — the App Store's version on sale
 * and the next one in review, every Play track, the console's and landing's active Worker
 * deployment — and EAS Update's newest update per channel below. Read-only and read on the server
 * (support `ops-releases-live.ts`); "Set minimum to <live>" only pre-fills the policy form, which
 * still needs a reason and the second factor.
 */

const SOURCE_OF: Record<OperatorRelease["platform"], OperatorLiveReleaseSource> = {
  ios: "app_store",
  android: "play",
  web: "web",
};

export function ReleasesScreen() {
  const { t } = useI18n();
  const q = useOperatorReleases();
  const live = useOperatorLiveReleases();
  const [target, setTarget] = useState<{ release: OperatorRelease; minimum?: string } | null>(null);
  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  const sourceOf = (s: OperatorLiveReleaseSource) =>
    live.data?.sources.find((x) => x.source === s) ?? null;
  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <RefreshAction
            isPending={q.isFetching || live.isFetching}
            onRefresh={() => {
              void q.refetch();
              void live.refetch();
            }}
          />
        }
        description={t("ops.releases.note")}
        title={t("ops.releases.title")}
      />
      <div className="grid gap-4 lg:grid-cols-3">
        {q.data.releases.map((r) => {
          const platform = t(`ops.releases.platform.${r.platform}`);
          const src = sourceOf(SOURCE_OF[r.platform]);
          const liveVersion = src?.state === "ok" ? src.liveVersion : null;
          return (
            <Section
              key={r.platform}
              actions={
                q.data.canEdit ? (
                  <div className="flex flex-wrap gap-2">
                    {liveVersion && liveVersion !== r.minimumVersion ? (
                      <Button
                        aria-label={t("ops.releases.live.useLiveOf", {
                          platform,
                          version: liveVersion,
                        })}
                        size="sm"
                        variant="tertiary"
                        onPress={() => setTarget({ release: r, minimum: liveVersion })}
                      >
                        {t("ops.releases.live.useLive", { version: liveVersion })}
                      </Button>
                    ) : null}
                    <Button
                      aria-label={t("ops.releases.editOf", { platform })}
                      size="sm"
                      variant="secondary"
                      onPress={() => setTarget({ release: r })}
                    >
                      {t("ops.releases.edit")}
                    </Button>
                  </div>
                ) : null
              }
              title={platform}
            >
              <Facts
                items={[
                  {
                    label: t("ops.releases.minimum"),
                    value: <span dir="ltr">{r.minimumVersion}</span>,
                  },
                  {
                    label: t("ops.releases.force"),
                    value: <span dir="ltr">{r.forceUpdateBelow}</span>,
                  },
                  {
                    label: t("ops.releases.url"),
                    value: r.updateUrl ? (
                      <span className="break-all" dir="ltr">
                        {r.updateUrl}
                      </span>
                    ) : (
                      t("ops.releases.defaultStore")
                    ),
                  },
                ]}
              />
              <LiveBlock
                isError={live.isError}
                isPending={live.isPending}
                source={src}
                title={t("ops.releases.live.titleOf", { platform })}
                onRetry={() => void live.refetch()}
              />
            </Section>
          );
        })}
      </div>
      <EasSection
        isError={live.isError}
        isPending={live.isPending}
        source={sourceOf("eas")}
        onRetry={() => void live.refetch()}
      />
      {!q.data.canEdit ? <p className="text-xs text-muted">{t("ops.releases.readOnly")}</p> : null}
      {target ? (
        <ReleaseDialog
          initialMinimum={target.minimum}
          release={target.release}
          onClose={() => setTarget(null)}
        />
      ) : null}
    </div>
  );
}

/** A source that isn't showing entries: loading, failed, not connected or unreachable. */
function LiveState({
  source,
  isPending,
  isError,
  onRetry,
}: {
  source: OperatorLiveReleaseSourceStatus | null;
  isPending: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  const { t, format } = useI18n();
  if (isPending)
    return (
      <div aria-busy="true" aria-label={t("ops.state.loading")} className="space-y-2" role="status">
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-2/3" />
      </div>
    );
  if (isError || !source) return <LoadError size="sm" onRetry={onRetry} />;
  if (source.state === "not_connected")
    return (
      <p className="text-sm text-muted">{t(`ops.releases.live.notConnected.${source.source}`)}</p>
    );
  if (source.state === "unavailable")
    return (
      <p className="text-sm text-muted" role="status">
        {t(`ops.releases.live.unavailable.${source.source}`, {
          time: format.dateTime(source.checkedAt),
        })}
      </p>
    );
  if (source.entries.length === 0)
    return <p className="text-sm text-muted">{t("ops.releases.live.empty")}</p>;
  return null;
}

const PLAY_TRACKS = new Set(["production", "beta", "alpha", "internal"]);
const PLAY_STATUSES = new Set(["completed", "inProgress", "halted", "draft"]);

/** A provider's state word, readable: WAITING_FOR_REVIEW → "Waiting for review". */
function humanise(word: string): string {
  const s = word
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function useEntryWords() {
  const { t } = useI18n();
  return {
    label(e: OperatorLiveReleaseEntry): string {
      switch (e.kind) {
        case "store_live":
        case "store_review":
          return t(`ops.releases.live.kind.${e.kind}`);
        case "play_track":
          return e.name && PLAY_TRACKS.has(e.name)
            ? t(`ops.releases.live.track.${e.name as "production" | "beta" | "alpha" | "internal"}`)
            : t("ops.releases.live.track.custom", { track: e.name ?? "" });
        case "web_worker":
          return e.name === "landing"
            ? t("ops.releases.live.worker.landing")
            : t("ops.releases.live.worker.console");
        default:
          return e.name ?? "";
      }
    },
    status(e: OperatorLiveReleaseEntry): string | null {
      if (!e.status) return null;
      if (e.kind === "play_track" && PLAY_STATUSES.has(e.status))
        return t(
          `ops.releases.live.playStatus.${e.status as "completed" | "inProgress" | "halted" | "draft"}`,
        );
      return humanise(e.status);
    },
  };
}

/** One platform's "Live now" lines under its policy. */
function LiveBlock({
  title,
  source,
  isPending,
  isError,
  onRetry,
}: {
  title: string;
  source: OperatorLiveReleaseSourceStatus | null;
  isPending: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  const { t, format } = useI18n();
  const words = useEntryWords();
  const entries = source?.state === "ok" ? source.entries : [];
  return (
    <div className="space-y-2 pt-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      <LiveState isError={isError} isPending={isPending} source={source} onRetry={onRetry} />
      {entries.length > 0 ? (
        <ul aria-label={title} className="space-y-2">
          {entries.map((e, i) => {
            const status = words.status(e);
            const meta = [
              e.build ? t("ops.releases.live.build", { build: e.build }) : null,
              status,
              e.detail,
              e.at ? format.dateTime(e.at) : null,
            ].filter((x): x is string => !!x);
            return (
              <li
                key={`${e.kind}-${e.name ?? ""}-${i}`}
                className="rounded-control border border-separator px-3 py-2 text-sm"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-muted">{words.label(e)}</span>
                  <span className="font-medium tabular-nums" dir="ltr">
                    {e.version ?? t("ops.releases.live.noVersion")}
                  </span>
                </div>
                {meta.length > 0 ? (
                  <p className="mt-0.5 text-xs text-muted" dir="auto">
                    {meta.join(" · ")}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {source?.state === "ok" ? (
        <p className="text-xs text-muted">
          {t("ops.releases.live.checked", { time: format.dateTime(source.checkedAt) })}
        </p>
      ) : null}
    </div>
  );
}

/** EAS Update: the newest update on each channel, per runtime version. */
function EasSection({
  source,
  isPending,
  isError,
  onRetry,
}: {
  source: OperatorLiveReleaseSourceStatus | null;
  isPending: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  const { t, format } = useI18n();
  const entries = source?.state === "ok" ? source.entries : [];
  return (
    <Section title={t("ops.releases.eas.title")}>
      <p className="text-sm text-muted">{t("ops.releases.eas.note")}</p>
      <LiveState isError={isError} isPending={isPending} source={source} onRetry={onRetry} />
      {entries.length > 0 ? (
        <SummaryTable
          caption={t("ops.releases.eas.title")}
          columns={[
            { id: "channel", header: t("ops.releases.eas.channel"), cell: (e) => e.name ?? "" },
            {
              id: "runtime",
              header: t("ops.releases.eas.runtime"),
              cell: (e) => <span dir="ltr">{e.version ?? t("ops.releases.live.noVersion")}</span>,
            },
            {
              id: "update",
              header: t("ops.releases.eas.update"),
              cell: (e) => (
                <span className="font-mono text-xs" dir="ltr">
                  {e.build ?? ""}
                </span>
              ),
            },
            { id: "branch", header: t("ops.releases.eas.branch"), cell: (e) => e.status ?? "" },
            {
              id: "platforms",
              header: t("ops.releases.eas.platforms"),
              cell: (e) =>
                e.platforms
                  .map((p) =>
                    p === "ios" || p === "android" || p === "web"
                      ? t(`ops.releases.platform.${p}`)
                      : p,
                  )
                  .join(", "),
            },
            {
              id: "published",
              header: t("ops.releases.eas.published"),
              cell: (e) => (e.at ? format.dateTime(e.at) : ""),
            },
            {
              id: "message",
              header: t("ops.releases.eas.message"),
              cell: (e) => <span dir="auto">{e.detail ?? ""}</span>,
            },
          ]}
          getRowId={(e) => `${e.name ?? ""}-${e.version ?? ""}`}
          minWidth={760}
          rows={entries}
        />
      ) : null}
      {source?.state === "ok" ? (
        <p className="text-xs text-muted">
          {t("ops.releases.live.checked", { time: format.dateTime(source.checkedAt) })}
        </p>
      ) : null}
    </Section>
  );
}

const VERSION = /^\d+(\.\d+){0,2}$/;

function ReleaseDialog({
  release,
  initialMinimum,
  onClose,
}: {
  release: OperatorRelease;
  /** "Set minimum to the live version": the live version, pre-filled (still needs a reason). */
  initialMinimum?: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const set = useSetOperatorRelease();
  const [minimum, setMinimum] = useState(initialMinimum ?? release.minimumVersion);
  const [force, setForce] = useState(release.forceUpdateBelow);
  const [url, setUrl] = useState(release.updateUrl ?? "");
  const valid =
    VERSION.test(minimum.trim()) &&
    VERSION.test(force.trim()) &&
    (url.trim() === "" || url.trim().startsWith("https://"));
  return (
    <ReasonDialog
      body={t("ops.releases.dialogBody")}
      canConfirm={valid}
      confirmLabel={t("ops.flags.save")}
      error={set.error}
      isOpen
      isPending={set.isPending}
      title={t("ops.releases.editOf", { platform: t(`ops.releases.platform.${release.platform}`) })}
      onClose={onClose}
      onConfirm={(reason) =>
        set.mutate(
          {
            platform: release.platform,
            minimumVersion: minimum.trim(),
            forceUpdateBelow: force.trim(),
            updateUrl: url.trim() || null,
            reason,
          },
          { onSuccess: onClose },
        )
      }
    >
      <TextField isRequired name="minimum" value={minimum} onChange={setMinimum}>
        <Label>{t("ops.releases.minimum")}</Label>
        <Input dir="ltr" inputMode="decimal" />
        {initialMinimum ? (
          <Description>
            {t("ops.releases.live.prefilled", {
              version: initialMinimum,
              previous: release.minimumVersion,
            })}
          </Description>
        ) : null}
      </TextField>
      <TextField isRequired name="force" value={force} onChange={setForce}>
        <Label>{t("ops.releases.force")}</Label>
        <Input dir="ltr" inputMode="decimal" />
      </TextField>
      <TextField name="url" value={url} onChange={setUrl}>
        <Label>{t("ops.releases.url")}</Label>
        <Input dir="ltr" placeholder="https://" type="url" />
      </TextField>
    </ReasonDialog>
  );
}
